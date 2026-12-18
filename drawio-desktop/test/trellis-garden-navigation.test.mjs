import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,read} from './helpers/garden-structures-harness.cjs';
import {assertButtonContract} from './helpers/button-contract.cjs';

async function canvas(t,options) {
    const f=fixture(t,options), {w,graph:g,garden,ui,value}=f;
    if (options?.opening) ui.editor=Object.assign(new w.mxEventSource(),ui.editor);
    for (const name of ['spatial','garden-placement','reference-core','project-location','location-editor','gestures','map-hierarchy','geographic-core','geographic-renderer','geographic'])
        w.eval(read('js/trellis-'+name+'.js'));
    w.Graph=class extends w.mxGraph {constructor(...args){super(...args);w.preview=this;}};
    w.ResizeObserver=class{constructor(fn){this.fn=fn;}observe(){w.resizeCanvas=this.fn;}disconnect(){}};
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
    g.__trellisModules ??= {clusters:{getCluster:cell=>cell===garden?cluster:null,revealCell(){}}};
    g.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo',canReadCell:c=>!c.denied};
    g.setSelectionCell(garden);
    const actions={zoomIn:{funct:()=>g.zoomIn()},zoomOut:{funct:()=>g.zoomOut()}};
    ui.actions.get=name=>actions[name];
    const events={};
    let z=1,center=[0,0],bearing=0;
    const map={
        on(k,fn){events[k]=fn;},getZoom:()=>z,getCenter:()=>({lng:center[0],lat:center[1]}),
        getBearing:()=>bearing,resize(){},fitBounds(bounds){this.fitted=bounds;},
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

async function openingCanvas(t,mode='Aerial') {
    const f=await canvas(t,{opening:true}), {w,ui,graph,garden,other,settle}=f;
    const file={fileObject:{path:'overview.drawio'}}, messages=[], folds=[];
    ui.editor.setStatus=message=>messages.push(message);
    garden.style=other.style='module=1;';
    w.eval(read('plugins/garden_planner_plugins/Modules_Standalone.js'));
    const clusters=graph.__trellisModules.clusters, focus=clusters.focusGarden;
    clusters.focusGarden=cell=>{folds.push(cell.id);return focus(cell);};
    w.eval(read('plugins/garden_planner_plugins/Garden_Dashboard.js'));
    ui.getCurrentFile=()=>file;
    const preferences=w.TrellisPreferences.install(ui);
    preferences.bucket('appearance',[],{global:true}).patch({canvasView:mode});
    preferences.bucket('dashboard',[],{windowLocal:true}).patch({garden:other.id});
    preferences.bucket('map-camera',[],{pageId:'project'}).patch({view:{
        garden:other.id,page:'',anchor:{lat:0,lng:.1,bearing:0},center:[.1,0],zoom:22
    }});
    const open=async()=>{ui.editor.fireEvent(new w.mxEventObject('fileLoaded','file',file));await settle();};
    const pins=()=>[...w.document.querySelectorAll('.trellis-map-pin')].filter(p=>!p.inert)
        .flatMap(p=>p.nodes.map(n=>n.item?.cell.id)).sort();
    const announce=()=>w.dispatchEvent(new w.CustomEvent('trellisSharingStatusChanged',{detail:{file}}));
    return {...f,open,pins,announce,messages,folds};
}

for (const mode of ['Map','Aerial']) test(mode+' opens and reopens with all project gardens visible and no selection',async t=>{
    const {w,open,pins,messages,folds,map,control,garden,other,settle,button}=await openingCanvas(t,mode);
    await open();
    assert.equal(control.focused(),null);
    assert.deepEqual(pins(),[garden.id,other.id]);
    assert.ok(Math.abs(map.getCenter().lng-.05)<.001);
    assert.deepEqual(folds,[]);
    assert.equal(w.document.querySelector('.trellis-garden-dashboard-picker-name').textContent,'Select garden…');
    button('○ Other').click();await settle();
    assert.equal(control.focused(),other);
    map.jumpTo({center:[.1,0],zoom:23});
    await open();
    assert.equal(control.focused(),null);
    assert.deepEqual(pins(),[garden.id,other.id]);
    assert.deepEqual(folds,[]);
    control.openGarden(garden);await settle();
    assert.equal(control.focused(),garden);
    assert.deepEqual(folds,[garden.id]);
    assert.deepEqual(messages,[]);
});

test('opening waits for membership, sharing and a late map without attempting to select a garden',async t=>{
    const {w,graph,open,pins,messages,folds,control,settle,garden,other,announce}=await openingCanvas(t);
    const mapReady=Promise.withResolvers(), sharingReady=Promise.withResolvers(), create=w.TrellisMap.create;
    let actor=null, pending=true;
    Object.assign(graph.__trellisUsers,{isEnabled:()=>true,getCurrentUser:()=>actor,canEditCell:()=>true});
    graph.__trellisSharing={isPendingCell:()=>pending,whenOpenReady:()=>sharingReady.promise};
    w.TrellisMap.create=async()=>{await mapReady.promise;return create();};
    await open();
    assert.deepEqual(messages,[]);
    actor={id:'member'};
    w.dispatchEvent(new w.CustomEvent('trellisUsersSessionChanged'));
    mapReady.resolve();await settle();
    assert.deepEqual(pins(),[]);
    sharingReady.resolve();await settle();
    pending=false;announce();await settle();
    assert.deepEqual(pins(),[garden.id,other.id]);
    assert.equal(control.focused(),null);
    assert.deepEqual(messages,[]);
    assert.deepEqual(folds,[]);
});

test('late opening callbacks respect explicit focus, panning and switching to Diagram',async t=>{
    const {graph,map,open,control,settle,choose,other}=await openingCanvas(t);
    for (const action of ['focus','pan','diagram']) {
        const ready=Promise.withResolvers();
        graph.__trellisSharing={whenOpenReady:()=>ready.promise};
        await open();
        if (action==='focus') control.openGarden(other);
        if (action==='pan') map.jumpTo({center:[12,25],zoom:10});
        if (action==='diagram') await choose('Diagram');
        const before=map.getCenter();
        ready.resolve();await settle();
        assert.deepEqual(map.getCenter(),before);
        assert.equal(control.active(),action!=='diagram');
        assert.equal(control.focused(),action==='focus'?other:null);
    }
});

test('Explore can select a garden while the opening map engine is still loading',async t=>{
    const {w,map,open,control,settle,button,other}=await openingCanvas(t);
    const ready=Promise.withResolvers(), create=w.TrellisMap.create;
    w.TrellisMap.create=async()=>{await ready.promise;return create();};
    await open();
    button('○ Other').click();
    ready.resolve();await settle();
    assert.equal(control.focused()?.id,other.id);
    assert.equal(map.getCenter().lng,.1);
});

test('opening fits the current project across pages without including library pins',async t=>{
    const {w,ui,graph,garden,other,anchor,open,pins,control,settle}=await openingCanvas(t);
    const second=new w.mxGraphModel(), third=garden.clone();
    third.id='third';
    anchor(garden,-15);anchor(other,15);anchor(third,30);
    second.add(second.getRoot().children[0],third);
    ui.currentPage={id:'a',root:graph.model.getRoot()};
    ui.pages=[ui.currentPage,{id:'b',root:second.getRoot()}];
    w.trellisGardenLibrary={list:async()=>({gardens:[
        {diagramId:'other-project',name:'Neighbor',available:true,mapGardens:[{lng:0,lat:0,name:'Neighbor garden'}]}
    ]})};
    await open();await settle();
    assert.deepEqual(pins(),[garden.id,other.id,third.id]);
    assert.equal(control.focused(),null);
    assert.equal(ui.currentPage.id,'a');
});

test('overview uses only located readable gardens and stays in Map when none remain',async t=>{
    const {open,pins,map,garden,other,control,S,anchor}=await openingCanvas(t,'Map');
    anchor(garden,-90);other.denied=true;
    await open();
    assert.deepEqual(pins(),[garden.id]);
    assert.ok(Math.abs(map.getCenter().lng+90)<.001);
    assert.equal(control.focused(),null);
    garden.value.removeAttribute(S.key);
    await open();
    assert.deepEqual(pins(),[]);
    assert.ok(control.active() && !control.focused());
});

test('Diagram still restores its remembered garden on file open',async t=>{
    const {graph,open,other,control,folds}=await openingCanvas(t,'Diagram');
    graph.clearSelection();
    await open();
    assert.equal(control.active(),false);
    assert.equal(graph.getSelectionCell()?.id,other.id);
    assert.deepEqual(folds,[other.id]);
});

test('Diagram offers a remembered geographic destination at workspace fit without changing startup',async t=>{
    const {w,graph:g,ui,control,settle,zoom,choose,garden,team,menu,button}=await canvas(t);
    const prefs=w.TrellisPreferences.install(ui).bucket('appearance',[],{global:true});
    const wrap=w.document.querySelector('.trellis-view-switch');
    const [main,toggle]=wrap.querySelectorAll('button');
    const options=wrap.querySelector('.trellis-view-options');
    g.view.setScale(.51);await settle();
    assert.ok(wrap.hidden);
    g.view.scaleAndTranslate(.5,2000,500);await settle();
    assert.equal(wrap.hidden,false,'exact fit includes the linked team regardless of pan');
    assert.equal(main.textContent,'Switch to Aerial');
    assertButtonContract(wrap);
    for (const b of [main,toggle,button('Map',options),button('Aerial',options)])
        assert.equal(b.dataset.trellisButtonVariant,'open');
    Object.defineProperty(g.container,'clientWidth',{value:800});
    w.resizeCanvas();await settle();
    assert.ok(wrap.hidden);
    g.view.setScale(.4);await settle();
    assert.ok(!wrap.hidden);
    team.denied=true;
    g.view.setScale(.45);await settle();
    assert.ok(!wrap.hidden,'inaccessible companions are excluded');
    team.denied=false;
    g.view.setScale(.1);await zoom(false);
    assert.ok(!control.active());
    toggle.click();
    assert.equal(options.hidden,false);
    assert.equal(w.document.activeElement,button('Aerial',options));
    options.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.ok(options.hidden);
    assert.equal(w.document.activeElement,toggle);
    toggle.click();button('Map',options).click();await settle();
    assert.equal(menu.querySelector('[aria-pressed=true]').textContent,'Map');
    assert.ok(control.focused()===garden && wrap.hidden);
    assert.equal(prefs.read('lastGeographicView'),'Map');
    assert.equal(prefs.read('canvasView','Diagram'),'Diagram');
    control.restorePreferredView();
    assert.ok(control.active());
    control.inDiagram(()=>garden);await settle();
    assert.ok(!control.active() && !wrap.hidden);
    main.click();await settle();
    control.restorePreferredView();
    assert.ok(control.active(),'refreshing preferences preserves a return to the shortcut view');
    await choose('Diagram');
    assert.equal(main.textContent,'Switch to Map');
    assert.equal(main.dataset.trellisButtonVariant,'open');
    assert.equal(options.querySelector('[aria-current=true]').textContent,'Map');
    const previous=w.Trellis.interactionModes;
    w.Trellis.interactionModes={getActive:()=>true,closeActiveAsync:async()=>false};
    main.click();await settle();
    assert.ok(!control.active());
    w.Trellis.interactionModes=previous;
    main.click();await settle();
    assert.equal(menu.querySelector('[aria-pressed=true]').textContent,'Map');
    control.dispose();
    assert.ok(!wrap.isConnected);
    const reopened=w.TrellisGeographic.install(ui);
    g.setSelectionCell(garden);
    g.view.setScale(.25);
    await settle();
    assert.ok(!reopened.active());
    assert.equal(w.document.querySelector('.trellis-view-switch button').textContent,'Switch to Map');
    reopened.dispose();
});

test('page fit and unlocated selections open a project overview without picking a garden',async t=>{
    const {w,graph:g,garden,S,control,settle,map,choose}=await canvas(t);
    const wrap=w.document.querySelector('.trellis-view-switch');
    g.clearSelection();
    g.view.setScale(.3);await settle();
    assert.ok(wrap.hidden);
    g.view.setScale(.1);await settle();
    assert.ok(!wrap.hidden);
    wrap.querySelector('button').click();await settle();
    assert.ok(map.fitted && !control.focused());
    await choose('Diagram');
    map.fitted=null;
    garden.value.removeAttribute(S.key);
    g.setSelectionCell(garden);
    g.view.setScale(.4);await settle();
    assert.ok(!wrap.hidden);
    wrap.querySelector('button').click();await settle();
    assert.ok(map.fitted && !control.focused());
    control.dispose();
});

test('wheel and toolbar zoom stay in the current view even over overlapping gardens',async t=>{
    const {w,graph:g,other,garden,anchor,control,choose,settle,zoom,map}=await canvas(t);
    const wheel=deltaY=>g.container.dispatchEvent(new w.WheelEvent('wheel',{
        bubbles:true,cancelable:true,ctrlKey:true,deltaY,clientX:500,clientY:350
    }));
    anchor(other,0);
    wheel(100);g.view.setScale(.1);await settle();
    assert.ok(!control.active());
    for (const mode of ['Map','Aerial']) {
        await choose(mode);
        const initial=map.getZoom();
        wheel(-100);await settle();
        assert.equal(map.getZoom(),initial+.5);
        await zoom(true);
        assert.ok(control.active() && !control.focused());
        assert.ok(w.document.querySelector('.trellis-map-project').inert);
        control.focusCell(garden);
        await zoom(true);
        assert.ok(control.active() && control.focused()===garden);
        assert.equal(g.getSelectionCount(),0);
        await choose('Diagram');
    }
    control.dispose();
});

test('only Open garden changes pages and restores the companion layout',async t=>{
    const {w,ui,graph:g,value,anchor,control,map,S,choose,zoom,button,settle}=await canvas(t);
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
    assert.equal(control.active(),true);
    assert.equal(ui.currentPage.id,'one');
    const pin=[...w.document.querySelectorAll('.trellis-map-pin')].find(b=>!b.inert && b.node?.item?.cell===garden);
    pin.click();
    button('Open garden',w.document.querySelector('.trellis-map-project')).click();
    await settle();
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

test('map browsing leaves personal folds alone and explicit garden navigation requests focus',async t=>{
    const {w,graph:g,garden,control,map,choose,button,settle}=await canvas(t);
    const opened=[];
    g.__trellisModules.clusters.focusGarden=cell=>opened.push(cell.id);
    await choose('Aerial');
    map.jumpTo({zoom:19,center:[0,0]});
    await settle();
    const pin=[...w.document.querySelectorAll('.trellis-map-pin[data-kind=garden]')].find(b=>!b.inert && b.node.item.cell===garden);
    pin.click();
    assert.deepEqual(opened,[]);
    button('Open garden',w.document.querySelector('.trellis-map-project')).click();
    await settle();
    assert.deepEqual(opened,[garden.id]);
    assert.equal(control.active(),false);
    control.returnToMap();
    await settle();
    assert.deepEqual(opened,[garden.id]);
    control.openGarden(garden);
    await settle();
    assert.deepEqual(opened,[garden.id,garden.id]);
    control.dispose();
});

for (const layer of ['Aerial','Map']) test(layer+' pins return through the lower-right switch only at workspace fit',async t=>{
    const {w,graph:g,ui,garden,control,map,choose,button,settle,menu}=await canvas(t);
    const prefs=w.TrellisPreferences.install(ui).bucket('appearance',[],{global:true});
    await choose(layer);
    map.jumpTo({zoom:19,center:[0,0]});
    await settle();
    const overview=map.getZoom();
    const card=w.document.querySelector('.trellis-map-project');
    const pin=()=>[...w.document.querySelectorAll('.trellis-map-pin[data-kind=garden]')].find(b=>!b.inert && b.node.item.cell===garden);
    pin().click();
    assert.equal(button('Open garden',card).hidden,false);
    assert.ok(button('Zoom to garden',card).hidden);
    button('Open garden',card).click();
    await settle();
    assert.equal(control.active(),false);
    assert.equal(g.getSelectionCell(),garden);
    assert.equal(control.returnView(),layer);
    const wrap=w.document.querySelector('.trellis-view-switch');
    prefs.patch({lastGeographicView:layer==='Map'?'Aerial':'Map'});
    g.view.setScale(.05);await settle();
    assert.ok(!wrap.hidden);
    assert.equal(wrap.querySelector('button').textContent,'Switch to '+layer);
    assert.equal(wrap.querySelector('[aria-current=true]').textContent,layer);
    g.view.setScale(.51);await settle();
    assert.ok(wrap.hidden);
    g.view.setScale(.5);await settle();
    assert.ok(!wrap.hidden);
    wrap.querySelector('button').click();await settle();
    assert.equal(control.active(),true);
    assert.equal(control.returnView(),null);
    assert.equal(menu.querySelector('[aria-pressed=true]').textContent,layer);
    assert.equal(map.getZoom(),overview);
    assert.deepEqual(map.getCenter(),{lng:0,lat:0});
    assert.ok(wrap.hidden);
    control.dispose();
});

test('alternate layer restores the saved camera from a standalone module at page fit',async t=>{
    const {w,graph:g,ui,control,map,choose,button,settle,menu}=await canvas(t);
    const prefs=w.TrellisPreferences.install(ui).bucket('appearance',[],{global:true});
    const module=g.insertVertex(null,'standalone','Standalone',200,200,100,100);
    await choose('Map');
    map.jumpTo({center:[2.32,48.21],zoom:12});await settle();
    control.inDiagram(()=>{g.setSelectionCell(module);return module;});await settle();
    const wrap=w.document.querySelector('.trellis-view-switch');
    g.view.setScale(.3);await settle();
    assert.ok(wrap.hidden);
    g.view.setScale(.1);await settle();
    assert.ok(!wrap.hidden);
    assert.equal(wrap.querySelector('button').textContent,'Switch to Map');
    wrap.querySelector('[aria-expanded]').click();
    button('Aerial',wrap).click();await settle();
    control.restorePreferredView();await settle();
    assert.equal(menu.querySelector('[aria-pressed=true]').textContent,'Aerial');
    assert.equal(control.returnView(),null);
    assert.ok(Math.abs(map.getCenter().lng-2.32)<1e-10);
    assert.equal(map.getCenter().lat,48.21);
    assert.equal(map.getZoom(),12);
    assert.equal(prefs.read('lastGeographicView'),'Aerial');
    assert.equal(prefs.read('canvasView'),'Map');
    control.dispose();
});

test('rotated gardens fit north-up, save their own bearing and survive undo, redo and reopen',async t=>{
    const {w,ui,map,garden,other,undo,control,S,choose,button,settle}=await canvas(t);
    w.trellisCityData={climate:async()=>{throw Error('Offline');}};
    const prefs=w.TrellisPreferences.install(ui).bucket('map-camera',[],{pageId:'project'});
    await choose('Map');
    for (const bearing of [27,90,-45,180]) {
        const original=garden.getAttribute(S.key);
        button('Edit').click();
        await settle();
        const preview=w.preview,proxy=preview.getSelectionCell();
        preview.selectionCellsHandler.getHandler(proxy).rotateCell(proxy,bearing-JSON.parse(original).bearing);
        await settle();
        button('Fit').click();
        await settle();
        const r=bearing*Math.PI/180,c=Math.abs(Math.cos(r)),s=Math.abs(Math.sin(r));
        const {width,height}=garden.geometry,k=S.scale(0,map.getZoom());
        assert.ok((width*c+height*s)*k<=876.001 && (width*s+height*c)*k<=360.001);
        assert.equal(Number(preview.getCellStyle(proxy).rotation),S.wrap(bearing));
        assert.equal(map.getBearing(),0);
        const form=w.document.querySelector('.trellis-map-explore form');
        button('Save pin only',form).click();
        button('Save location',form).click();
        await settle();
        const saved=garden.getAttribute(S.key);
        assert.deepEqual(JSON.parse(saved),{...JSON.parse(original),bearing:S.wrap(bearing)});
        assert.equal(map.getBearing(),0);
        undo.undo();await settle();
        assert.equal(garden.getAttribute(S.key),original);
        assert.equal(map.getBearing(),0);
        undo.redo();await settle();
        assert.equal(garden.getAttribute(S.key),saved);
        assert.equal(map.getBearing(),0);
        control.focusCell(other);await settle();
        control.focusCell(garden);await settle();
        assert.equal(map.getBearing(),0);
        await choose('Diagram');
        const view=prefs.read('view',null);
        assert.equal(view.bearing,0);
        assert.equal(view.anchor.bearing,S.wrap(bearing));
        prefs.patch({view:{...view,center:[.000003,0],zoom:20,bearing:37}});
        await choose('Aerial');
        assert.deepEqual([map.getCenter().lng,map.getZoom(),map.getBearing()],[.000003,20,0]);
        assert.equal(garden.getAttribute(S.key),saved);
        await choose('Map');
    }
    control.dispose();
});

test('resizing from the left preserves beds, clamps the edge and saves bearing and size in one undo',async t=>{
    const {w,graph:g,garden,undo,control,S,choose,button,settle,value}=await canvas(t,{plugins:['Modules_Standalone.js','Deep_Click_Through.js']});
    const bed=g.insertVertex(garden,null,value({label:'Bed'}),125,130,300,120);
    const original=garden.getAttribute(S.key);
    let preview;
    w.Graph=class extends w.mxGraph {constructor(...args){super(...args);preview=this;}};
    w.trellisCityData={climate:async()=>{throw Error('Offline');}};
    await choose('Map');
    undo.clear();
    button('Edit').click();
    await settle();
    assert.ok(w.document.querySelector('[data-placement-object=garden]'));
    const proxy=preview.getSelectionCell();
    const handler=preview.selectionCellsHandler.getHandler(proxy);
    handler.union(proxy.geometry,600,0,3);
    handler.resizeCell();
    handler.reset();
    await settle();
    assert.equal(proxy.geometry.width,875);
    preview.selectionCellsHandler.getHandler(proxy).rotateCell(proxy,30);
    await settle();
    assert.equal(garden.geometry.width,1000);
    assert.equal(bed.geometry.x,125);
    assert.equal(garden.getAttribute(S.key),original);
    assert.equal(undo.history.length,0);
    const form=w.document.querySelector('.trellis-map-explore form');
    button('Save pin only',form).click();
    button('Save location',form).click();
    await settle();
    assert.equal(undo.history.length,1,form.textContent);
    assert.equal(garden.geometry.width,875);
    assert.equal(garden.geometry.x,225);
    assert.equal(bed.geometry.x,0);
    assert.equal(bed.geometry.width,300);
    assert.equal(JSON.parse(garden.getAttribute(S.key)).bearing,30);
    assert.ok(JSON.parse(garden.getAttribute(S.key)).lng>0);
    undo.undo();
    assert.equal(garden.geometry.width,1000);
    assert.equal(garden.geometry.x,100);
    assert.equal(bed.geometry.x,125);
    assert.equal(garden.getAttribute(S.key),original);
    control.dispose();
});

test('map export, canvas fallback and placement omit planting subtrees and standalone circles',async t=>{
    const {w,graph:g,garden,choose,button,value,control,settle}=await canvas(t);
    const bed=g.insertVertex(garden,'bed',value({garden_bed:'1'}),20,50,220,260);
    const group=g.insertVertex(bed,'group',value({tiler_group:'1'}),10,10,111,112);
    g.insertVertex(group,'label',value({label:'Beans'}),5,5,113,114);
    g.insertVertex(garden,'circle',value({plant_tiler:'1'}),60,80,115,116);
    const drawn=[], exported=[];
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({rect(x,y,width){drawn.push(width);}},
        {get:(obj,k)=>obj[k]||(()=>{})});
    w.TrellisFieldRuntime={renderGarden(_graph,items){
        exported.push(items.map(c=>c.id).join(','));
        throw Error('force canvas fallback');
    }};
    await choose('Map');
    assert.ok(exported.includes(garden.id+',bed'));
    assert.ok(drawn.includes(220));
    assert.ok(!drawn.some(width=>[111,113,115].includes(width)));
    drawn.length=0;
    button('Edit').click();
    await settle();
    assert.equal(w.document.querySelectorAll('[data-placement-object=bed]').length,1);
    assert.ok(!drawn.some(width=>[111,113,115,220].includes(width)));
    control.dispose();
});

test('large garden drags preview every bed but keep a single move target',async t=>{
    const {w,graph:g,garden,control,choose,button,settle,value}=await canvas(t);
    for (let i=0;i<40;i++)
        g.insertVertex(garden,'bed'+i,value({garden_bed:'1'}),20+80*(i%8),20+80*Math.floor(i/8),40,50);
    await choose('Map');
    button('Edit').click();
    await settle();
    const p=w.preview, drag=p.graphHandler;
    const [outline,...beds]=p.getChildVertices(p.getDefaultParent());
    assert.equal(beds.length,40);
    drag.start(outline,100,100);
    assert.equal(drag.cells.length,1);
    assert.equal(drag.cells[0],outline);
    assert.equal(p.getSelectionCount(),1);
    assert.equal(drag.cellCount,41);
    assert.ok(beds.every(b=>drag.isCellMoving(b)));
    drag.checkPreview();
    assert.ok(drag.livePreviewActive);
    p.container.dispatchEvent(new w.Event('trellis-cancel-drag'));
    assert.equal(drag.allCells,null);
    p.setSelectionCell(beds[0]);
    drag.start(beds[0],100,100);
    assert.equal(drag.cellCount,1);
    assert.ok(drag.isCellMoving(beds[0]));
    assert.ok(!drag.isCellMoving(outline));
    drag.reset();
    control.dispose();
});

const placementPlugins=['Modules_Standalone.js','Garden_Beds.js','Planting_Group.js'];
const dimensions=r=>[r.x,r.y,r.width,r.height];

async function resizeDraft(f,index,dx,dy) {
    const p=f.w.preview, outline=p.getSelectionCell();
    const handler=p.selectionCellsHandler.getHandler(outline);
    handler.union(outline.geometry,dx,dy,index);
    handler.resizeCell();
    handler.reset();
    await f.settle();
    return outline;
}
async function saveDraft({w,button,settle}) {
    const form=w.document.querySelector('.trellis-placement-form form');
    button('Save pin only',form)?.click();
    await settle();
    button('Save location',form).click();
    await settle();
    return form;
}

for (const [marker,folded] of [['garden_module',false],['garden_module',true],['trellis_garden_module',true],['module_type',false]])
test('placement saves a rotated bed and the expanded '+marker+' footprint, folded='+folded,async t=>{
    const f=await canvas(t,{plugins:placementPlugins,width:390,height:820});
    const {w,graph:g,ui,garden,control,choose,button,settle,value,undo,S,serialized}=f;
    garden.value.removeAttribute('garden_module');
    garden.setAttribute(marker,marker==='module_type'?'garden':'1');
    g.model.setStyle(garden,'swimlane;startSize=23;module=1;');
    const bed=g.insertVertex(garden,'bed',value({garden_bed:1,label:'Bed 1'}),110,300,100,200,'rotation=45;');
    w.trellisCityData={climate:async()=>{throw Error('Offline')}};
    w.eval(read('js/trellis-local-view.js'));
    const local=w.TrellisLocalView.install(ui);
    if (folded) g.foldCells(true,false,[garden]);
    const card=dimensions(garden.geometry).slice(2);
    const original=local.canonical(serialized);
    undo.clear();
    await choose('Aerial');
    button('Edit').click();
    await settle();
    assert.deepEqual(dimensions(w.preview.getSelectionCell().geometry),[0,0,390,820]);
    const outline=await resizeDraft(f,7,340,-195);
    const p=w.preview, proxy=p.getChildVertices(p.getDefaultParent())[1];
    p.setSelectionCell(proxy);
    p.graphHandler.moveCells([proxy],305,0);
    await settle();
    assert.deepEqual(dimensions(outline.geometry),[0,0,730,625]);
    assert.deepEqual(dimensions(proxy.geometry),[415,300,100,200]);
    const form=await saveDraft(f);
    assert.ok(!form.isConnected,form.textContent);
    assert.equal(!!garden.collapsed,folded);
    if (folded) assert.deepEqual(dimensions(garden.geometry).slice(2),card);
    assert.deepEqual(dimensions(S.gardenBounds(garden)),[100,100,730,625]);
    assert.deepEqual(dimensions(bed.geometry),[415,300,100,200]);
    assert.equal(undo.history.length,1);
    const saved=local.canonical(serialized);
    const reopened=new w.mxCodec(w.mxUtils.parseXml(saved));
    const model=reopened.decode(reopened.document.documentElement);
    assert.deepEqual(dimensions(model.getCell('garden').geometry),[100,100,730,625]);
    assert.deepEqual(dimensions(model.getCell('bed').geometry),[415,300,100,200]);
    assert.equal(model.getCell('bed').style,bed.style);
    assert.equal(model.getCell('garden').getAttribute(S.key),garden.getAttribute(S.key));
    w.eval(read('js/trellis-field-runtime.js'));
    const [svgGarden,svgBed]=w.TrellisFieldRuntime.copyGarden(g,[garden,bed]);
    assert.deepEqual(dimensions(svgGarden.geometry),dimensions(S.gardenBounds(garden)));
    assert.deepEqual(dimensions(svgBed.geometry),dimensions(bed.geometry));
    button('Edit').click();await settle();
    assert.deepEqual(dimensions(w.preview.getSelectionCell().geometry),[0,0,730,625]);
    button('Cancel',w.document.querySelector('.trellis-placement-form')).click();
    await choose('Diagram');
    undo.undo();
    assert.equal(local.canonical(serialized),original);
    undo.redo();
    assert.equal(local.canonical(serialized),saved);
    if (folded) g.foldCells(false,false,[garden]);
    assert.deepEqual(dimensions(garden.geometry),[100,100,730,625]);
    assert.equal(!!garden.collapsed,false);
    control.dispose();
});

test('authored folded garden shifts a nested bed and edge structure once, preserving external margins',async t=>{
    const f=await canvas(t,{plugins:placementPlugins});
    const {w,graph:g,ui,garden,control,choose,button,settle,value,undo,S,serialized}=f;
    g.model.setStyle(garden,'swimlane;module=1;module_external_margin=20;');
    const parent=g.insertVertex(garden,'container','',200,150,350,300);
    const bed=g.insertVertex(parent,'bed',value({garden_bed:1}),100,50,120,120,'rotation=45;');
    const shed=f.api.create(garden,{x:1000,y:700});
    const neighbor=g.insertVertex(null,'peer','',1120,100,200,300,'swimlane;module=1;module_external_margin=20;');
    g.foldCells(true,false,[garden]);
    const card=dimensions(garden.geometry).slice(2);
    assert.ok(card[0]<1000 && card[1]<700);
    w.eval(read('js/trellis-local-view.js'));
    const view=w.TrellisLocalView.install(ui);
    w.trellisCityData={climate:async()=>{throw Error('Offline')}};
    const original=serialized();
    undo.clear();
    await choose('Map');
    button('Edit').click();await settle();
    await resizeDraft(f,0,130,60);
    await resizeDraft(f,4,100,0);
    const form=await saveDraft(f);
    assert.ok(!form.isConnected,form.textContent);
    await choose('Diagram');
    assert.deepEqual(dimensions(S.gardenBounds(garden)),[230,160,970,640]);
    assert.deepEqual(dimensions(garden.geometry).slice(2),card);
    assert.deepEqual(dimensions(parent.geometry),[70,90,350,300]);
    assert.deepEqual(dimensions(bed.geometry),[100,50,120,120]);
    assert.deepEqual(dimensions(shed.geometry),[670,440,200,200]);
    assert.equal(neighbor.geometry.x,1220);
    assert.equal(undo.history.length,1);
    undo.undo();
    assert.equal(serialized(),original);
    undo.redo();
    g.foldCells(false,false,[garden]);
    view.apply(()=>{});
    assert.deepEqual(dimensions(S.gardenBounds(garden)),[230,160,970,640]);
    control.dispose();
});

test('all eight handles preserve the opposite edges and stationary rotated bed on save',async t=>{
    const f=await canvas(t,{plugins:placementPlugins});
    const {w,graph:g,garden,control,choose,button,settle,value,S}=f;
    const bed=g.insertVertex(garden,'bed',value({garden_bed:1}),210,200,100,200,'rotation=45;');
    w.trellisCityData={climate:async()=>{throw Error('Offline')}};
    await choose('Map');
    for (let i=0;i<8;i++) {
        const [x,y,width,height]=dimensions(garden.geometry);
        const before=S.anchor(garden.getAttribute(S.key));
        const left=[0,3,5].includes(i),right=[2,4,7].includes(i),top=i<3,bottom=i>4;
        button('Edit').click();await settle();
        await resizeDraft(f,i,left?-21:21,top?-18:18);
        const form=await saveDraft(f);
        assert.ok(!form.isConnected,form.textContent);
        assert.deepEqual(dimensions(garden.geometry),[x-(left?21:0),y-(top?18:0),width+(left||right?21:0),height+(top||bottom?18:0)]);
        assert.equal(garden.geometry.x+bed.geometry.x,310);
        assert.equal(garden.geometry.y+bed.geometry.y,300);
        assert.equal(Number(g.getCellStyle(bed).rotation),45);
        const [dx,dy]=S.inverse(before,...S.forward(S.anchor(garden.getAttribute(S.key)),0,0));
        assert.ok(Math.abs(dx-(right-left)*10.5)<1e-5 && Math.abs(dy-(bottom-top)*9)<1e-5);
    }
    control.dispose();
});

test('missing, ignored or partially applied placement writes leave the draft open and retryable',async t=>{
    const f=await canvas(t,{plugins:placementPlugins});
    const {w,graph:g,garden,control,choose,button,settle,value,undo,serialized}=f;
    const bed=g.insertVertex(garden,'bed',value({garden_bed:1}),110,140,100,200);
    const original=serialized(), modules=g.__trellisModules, apply=modules.applyGardenFootprint;
    undo.clear();
    w.trellisCityData={climate:async()=>{throw Error('Offline')}};
    await choose('Aerial');
    button('Edit').click();await settle();
    await resizeDraft(f,0,-40,-50);
    for (const handler of [undefined,()=>{},(cell,draft)=>{
        const old=bed.geometry;
        apply(cell,draft);
        g.model.setGeometry(bed,old);
    }]) {
        modules.applyGardenFootprint=handler;
        const form=await saveDraft(f);
        assert.ok(form.isConnected);
        assert.match(form.textContent,/Not saved/);
        assert.equal(serialized(),original);
        assert.equal(undo.history.length,0);
    }
    modules.applyGardenFootprint=apply;
    const form=await saveDraft(f);
    assert.ok(!form.isConnected,form.textContent);
    assert.deepEqual(dimensions(bed.geometry),[150,190,100,200]);
    assert.equal(undo.history.length,1);
    control.dispose();
});

test('native bed handles keep edits private, carry hidden contents and undo in one step',async t=>{
    const {w,graph:g,garden,undo,control,choose,button,settle,value}=await canvas(t,{plugins:['Modules_Standalone.js','Garden_Beds.js','Planting_Group.js']});
    const bed=g.insertVertex(garden,'bed',value({garden_bed:'1',label:'Bed'}),100,150,200,120);
    const crop=g.insertVertex(garden,'crop',value({tiler_group:'1',bed_auto_fit:'0'}),175,185,50,50);
    g.model.setVisible(crop,false);
    const original=JSON.stringify([bed.geometry,bed.style,crop.geometry]);
    await choose('Map');
    const selectBed=()=>{
        const p=w.preview, [outline,b]=p.getChildVertices(p.getDefaultParent());
        assert.ok(p.isCellSelected(outline));
        assert.equal(p.getChildVertices(p.getDefaultParent()).length,2);
        p.setSelectionCell(b);
        return b;
    };
    undo.clear();
    button('Edit').click();
    const b=selectBed();
    w.preview.graphHandler.moveCells([b],50,30);
    await settle();
    assert.equal(b.geometry.x,150);
    assert.equal(b.geometry.y,180);
    assert.equal(g.getSelectionCount(),0);
    button('Cancel',w.document.querySelector('.trellis-map-explore form')).click();
    await settle();
    assert.equal(JSON.stringify([bed.geometry,bed.style,crop.geometry]),original);
    button('Edit').click();
    const next=selectBed();
    w.preview.graphHandler.moveCells([next],50,30);
    await settle();
    const h=w.preview.selectionCellsHandler.getHandler(next);
    h.rotateCell(next,90);
    await settle();
    const resize=w.preview.selectionCellsHandler.getHandler(next);
    resize.union(next.geometry,40,0,4);
    resize.resizeCell(); resize.reset();
    await settle();
    assert.equal(JSON.stringify([bed.geometry,bed.style,crop.geometry]),original);
    assert.equal(undo.history.length,0);
    const form=w.document.querySelector('.trellis-map-explore form');
    button('Save location',form).click();
    await settle();
    assert.equal(undo.history.length,1,form.textContent);
    assert.equal(bed.geometry.width,240);
    assert.equal(Number(g.getCellStyle(bed).rotation),90);
    assert.deepEqual([bed.geometry.x,bed.geometry.y],[130,200]);
    assert.deepEqual([crop.geometry.x,crop.geometry.y],[225,215]);
    assert.equal(crop.visible,false);
    undo.undo();
    assert.equal(JSON.stringify([bed.geometry,bed.style,crop.geometry]),original);
    undo.redo();
    assert.equal(bed.geometry.width,240);
    control.dispose();
});

test('resizing an occupied bed requires confirmation, rejects access loss and refits once',async t=>{
    const {w,graph:g,garden,undo,control,choose,button,settle,value}=await canvas(t,{plugins:['Modules_Standalone.js','Garden_Beds.js','Planting_Group.js']});
    const bed=g.insertVertex(garden,'bed',value({garden_bed:'1',label:'North'}),100,150,200,120);
    const crop=g.insertVertex(garden,'crop',value({tiler_group:'1',label:'Carrots',plant_abbr:'CAR',
        spacing_x_cm:'25',spacing_y_cm:'25',veg_diameter_cm:'10',bed_fit_width:'1',bed_auto_fit:'1'}),100,150,200,100);
    const resized=bed.geometry.clone();
    resized.width=280;
    undo.clear();
    g.resizeCells([bed],[resized],false);
    const expected=[crop.geometry.width,crop.geometry.height,crop.getAttribute('plant_count_actual')];
    assert.notEqual(expected[0],200);
    undo.undo();
    assert.equal(crop.geometry.width,200);
    await choose('Map');
    button('Edit').click();
    const p=w.preview, b=p.getChildVertices(p.getDefaultParent())[1];
    p.setSelectionCell(b);
    const handler=p.selectionCellsHandler.getHandler(b);
    handler.union(b.geometry,80,0,4);
    handler.resizeCell(); handler.reset();
    await settle();
    undo.clear();
    const form=w.document.querySelector('.trellis-map-explore form');
    const save=()=>button('Save location',form).click();
    let question;
    w.confirm=message=>{question=message;return false;};
    save();
    assert.match(question,/North.*1 fitted planting group/);
    assert.equal(undo.history.length,0);
    assert.equal(bed.geometry.width,200);
    g.__trellisUsers.canEditCell=cell=>cell!==crop;
    w.confirm=()=>true;
    save();
    assert.match(form.textContent,/Not saved/);
    assert.equal(undo.history.length,0);
    delete g.__trellisUsers.canEditCell;
    save();
    await settle();
    assert.equal(undo.history.length,1,form.textContent);
    assert.equal(bed.geometry.width,280);
    assert.deepEqual([crop.geometry.width,crop.geometry.height,crop.getAttribute('plant_count_actual')],expected);
    undo.undo();
    assert.equal(bed.geometry.width,200);
    assert.equal(crop.geometry.width,200);
    control.dispose();
});

test('starting a garden from the map carries its adjusted size into setup without touching the project',async t=>{
    const {w,graph:g,control,S,choose,button,settle,undo,map,serialized}=await canvas(t);
    let setup, preview;
    w.Graph=class extends w.mxGraph {constructor(...args){super(...args);preview=this;}};
    g.__trellisSettings={
        gardenDimensions:()=>({width:400,height:800}),
        createGarden(_point,options){setup=options;return true;}
    };
    w.trellisCityData={climate:async()=>{throw Error('Offline');}};
    await choose('Map');
    const before=serialized(),initialZoom=map.getZoom();
    undo.clear();
    control.createModule('garden');
    await settle();
    const proxy=preview.getSelectionCell(),handler=preview.selectionCellsHandler.getHandler(proxy);
    handler.union(proxy.geometry,50,80,7);
    handler.resizeCell();
    handler.reset();
    await settle();
    const form=w.document.querySelector('.trellis-map-explore form');
    button('Save pin only',form).click();
    button('Continue',form).click();
    await settle();
    assert.equal(setup.footprint.width,450);
    assert.equal(setup.footprint.height,880);
    assert.ok(JSON.parse(setup.location[S.key]).lng>0);
    assert.equal(serialized(),before);
    assert.equal(undo.history.length,0);
    setup.onClose();
    await settle();
    assert.equal(control.active(),true);
    assert.equal(map.getZoom(),initialZoom);
    control.dispose();
});

test('read-only files and revoked placement access cannot write a draft',async t=>{
    const {w,ui,control,S,garden,choose,button,settle,map,undo}=await canvas(t);
    let editable=false;
    const file={isEditable:()=>editable};
    ui.getCurrentFile=()=>file;
    await choose('Map');
    assert.equal(button('Edit'),undefined);
    map.jumpTo({zoom:19,center:[0,0]});
    await settle();
    w.document.querySelector('.trellis-map-pin[data-kind=garden]:not([inert])').click();
    assert.equal(button('Open garden',w.document.querySelector('.trellis-map-project')).hidden,true);
    editable=true;
    control.focusCell(garden);
    await settle();
    button('Edit').click();
    await settle();
    const form=w.document.querySelector('.trellis-map-explore form');
    const before=garden.getAttribute(S.key);
    undo.clear();
    editable=false;
    button('Save location',form).click();
    assert.match(form.textContent,/Not saved/);
    assert.equal(garden.getAttribute(S.key),before);
    assert.equal(undo.history.length,0);
    control.dispose();
});

function dragPin(w,dx) {
    const preview=w.preview;
    preview.graphHandler.moveCells([preview.getSelectionCell()],dx/preview.view.scale,0);
}

for (const mode of ['Map','Aerial']) test(mode+' saves directly to one persistent garden popup',async t=>{
    const {w,graph,garden,other,anchor,control,choose,button,settle,map}=await canvas(t);
    const grouped=mode==='Aerial';
    if (grouped) anchor(other);
    await choose(mode);
    control.focusCell(garden);
    await settle();
    const card=w.document.querySelector('.trellis-map-project');
    const table=(...names)=>({columns:names.map(name=>({name})),pk:['city_id'],foreignKeys:[]});
    graph.__trellisReferences={read:()=>({schema:{
        Cities:table('city_id','city_name','latitude','longitude'),
        CityWeatherMonthly:table('city_id','weather_month')
    }})};
    w.trellisCityData={climate:async()=>({city:{latitude:0,longitude:0},monthly:[],provenance:{source:'nasa-power'}})};
    const moves=[],jump=map.jumpTo;
    let pending;
    map.isEasing=()=>!!pending;
    map.easeTo=camera=>{moves.push('ease');pending=camera;};
    map.jumpTo=camera=>{moves.push('jump');jump(camera);};
    w.matchMedia=()=>({matches:grouped});
    button('Edit').click();
    if (pending) {jump(pending);pending=null;}
    await settle();
    dragPin(w,10);
    await settle();
    moves.length=0;
    button('Save location',w.document.querySelector('.trellis-placement-form')).click();
    await settle();
    assert.deepEqual(moves,grouped?['jump']:['ease']);
    if (pending) {
        assert.ok(card.inert);
        assert.ok(pending.duration>0);
        jump(pending);pending=null;
        await settle();
    }
    assert.equal(w.document.querySelector('.trellis-focus-bar'),null);
    const pin=w.document.querySelector('.trellis-map-pin[aria-expanded=true]');
    assert.equal(pin?.dataset.kind,grouped?'group':'garden');
    assert.equal(card.inert,false);
    assert.equal(card.querySelector('strong').textContent,pin.nodes.find(n=>n.item.cell===garden).name);
    assert.equal(button('← All locations',card).hidden,!grouped);
    assert.deepEqual([...card.querySelectorAll('.trellis-pin-actions button:not([hidden])')].map(b=>b.textContent),
        ['Open garden','Adjust location']);
    await new Promise(resolve=>setTimeout(resolve,100));
    await settle();
    assert.equal(card.inert,false);
    button('×',card).click();
    jump({zoom:map.getZoom()+.01});
    await settle();
    assert.ok(card.inert);
    control.dispose();
});

test('a placement transaction rejects unrelated geometry from another garden',async t=>{
    const {w,graph,other,control,garden,S,choose,button,settle,undo}=await canvas(t);
    await choose('Map');
    button('Edit').click();await settle();
    const before=other.geometry,location=garden.getAttribute(S.key);
    let attempted=false;
    graph.__trellisModules.applyGardenFootprint=()=>{
        attempted=true;
        const moved=before.clone();moved.x+=10;
        graph.model.setGeometry(other,moved);
    };
    undo.clear();
    const form=w.document.querySelector('.trellis-placement-form form');
    button('Save location',form).click();await settle();
    assert.match(form.textContent,/Not saved/);
    assert.ok(attempted);
    assert.equal(other.geometry.x,before.x);
    assert.equal(garden.getAttribute(S.key),location);
    assert.equal(undo.history.length,0);
    control.dispose();
});

test('multiple placement adjustments reuse weather and commit only once on Save location',async t=>{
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
    const first=garden.getAttribute(S.key);
    dragPin(w,25);
    assert.equal(garden.getAttribute(S.key),first);
    assert.equal(undo.history.length,0);
    assert.equal(requests,1);
    button('Save location',form).click();
    assert.notEqual(garden.getAttribute(S.key),first);
    assert.equal(undo.history.length,1);
    assert.ok(!form.isConnected);
    control.dispose();
});

test('offline placement requires confirmation and cancel restores the saved footprint',async t=>{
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
    assert.match(form.textContent,/Retrieving local climate/);
    assert.equal(garden.getAttribute(S.key),original);
    assert.equal(requests.length,1);
    assert.equal(w.document.querySelectorAll('[data-placement-handle]').length,9);
    drop(40);await settle();
    const camera=[map.getZoom(),map.getCenter().lng];
    requests[0].reject(Error('Offline'));await settle();
    assert.match(form.textContent,/unavailable/);
    assert.equal(garden.getAttribute(S.key),original);
    fallback();await settle();
    assert.equal(garden.getAttribute(S.key),original);
    button('Save location',form).click();
    const latest=garden.getAttribute(S.key);
    assert.notEqual(latest,original);
    assert.equal(undo.history.length,1);
    button('Edit').click();
    map.jumpTo({center:[JSON.parse(latest).lng,0],zoom:S.zoom(0,1)});
    await zoom(true);
    assert.ok(control.active(),'placement blocks zoom navigation');
    drop(20);await settle();
    button('Cancel',w.document.querySelector('.trellis-map-explore form')).click();
    requests.at(-1).reject(Error('late'));await settle();
    assert.equal(garden.getAttribute(S.key),latest);
    undo.undo();assert.equal(garden.getAttribute(S.key),original);
    undo.redo();assert.equal(garden.getAttribute(S.key),latest);
    const reopened=new w.mxGraphModel();
    new w.mxCodec().decode(w.mxUtils.parseXml(serialized()).documentElement,reopened);
    assert.equal(reopened.getCell(garden.id).getAttribute(S.key),latest);
    assert.equal(garden.geometry.x,100);
    control.dispose();
});

test('authorized previews retire on pending contents, project loss and late image completion',async t=>{
    const {w,ui,graph,garden,control,choose,settle,value,map}=await canvas(t);
    t.after(()=>{if(w.document)control.dispose();});
    const child=graph.insertVertex(garden,'inner',value({garden_bed:1}),1,2,20,20);
    const images=[],painted=[],jobs=[];
    w.requestIdleCallback=fn=>jobs.push(fn);
    w.cancelIdleCallback=()=>{};
    let status;
    w.trellisShare={onStatus(fn){status=fn;return ()=>{};}};
    w.TrellisFieldRuntime={normalizePreviewColors(){},renderGarden(graph,cells){
        const svg=w.document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('width','100');svg.setAttribute('height','100');
        svg.textContent=cells.map(c=>c.id).join(',');
        return {svg,x:0,y:0};
    }};
    w.TrellisContentPolicy={imageSource:s=>s};
    w.Image=class {set src(s){this.data=decodeURIComponent(s);images.push(this);}};
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({drawImage(img){painted.push(img.data);}},
        {get:(target,k)=>target[k]||(()=>{})});
    await choose('Map');control.focusCell(garden);await settle();
    assert.equal(images.length,0);
    jobs.shift()();assert.match(images[0].data,/inner/);
    const late=images[0].onload;
    images[0].onload();await settle();assert.ok(painted.length);
    painted.length=0;
    graph.__trellisSharing={isPendingCell:c=>c===child};
    w.dispatchEvent(new w.CustomEvent('trellisSharingStatusChanged',{detail:{file:ui.getCurrentFile?.()}}));
    late();map.jumpTo({zoom:map.getZoom()+.01});await settle();
    assert.equal(painted.length,0);
    jobs.shift()();assert.doesNotMatch(images[1].data,/inner/);
    const stale=images[1].onload;
    status([{diagramId:'demo',revoked:true}]);
    stale();await settle();
    assert.equal(control.focused(),null);
    assert.equal(control.currentGardens().length,0);
    assert.equal(w.document.querySelector('.trellis-focus-bar'),null);
    assert.ok(w.document.querySelector('.trellis-map-project').inert);
    assert.equal(w.document.querySelector('.trellis-map-pin'),null);
    assert.equal(painted.length,0);
    status([]);await settle();
    assert.equal(control.currentGardens().length,2);
});

test('publish and withdraw use the complete native edit transaction and undo independently',async t=>{
    const {w,ui,graph,garden,control,choose,settle,button,undo}=await canvas(t);
    t.after(()=>{if(w.document)control.dispose();});
    w.eval(read('js/trellis-edit-context.js'));
    w.TrellisEditContext.install(ui);
    const errors=[];
    ui.handleError=e=>errors.push(e.message);
    w.confirm=()=>true;
    Object.assign(graph.__trellisUsers,{isEnabled:()=>true,getCurrentUser:()=>({id:'owner'}),canEditCell:()=>true});
    garden.setAttribute('trellis_owner_user_id','owner');
    w.trellisGardenCommunities={list:async()=>({communities:[{id:'c',name:'Club',joined:true,
        gardens:[{diagramId:'demo',name:'Orchard',joined:true,bindingGeneration:1}]}]})};
    await choose('Map');control.focusCell(garden);await settle();
    const key='trellis_geographic_publication',before=undo.history.length;
    async function setVisibility(value){
        w.document.querySelector('[aria-label="Location visibility"]').value=value;
        button('Update published pin').click();
        await new Promise(r=>w.setTimeout(r,90));await settle();
        assert.deepEqual(errors,[]);
    }
    await setVisibility('approximate');
    const grant=garden.getAttribute(key);
    assert.equal(JSON.parse(grant).visibility,'approximate');
    await setVisibility('private');
    assert.ok(!garden.getAttribute(key));
    assert.equal(undo.history.length,before+2);
    undo.undo();assert.equal(garden.getAttribute(key),grant);
    undo.undo();assert.ok(!garden.getAttribute(key));
    await new Promise(r=>w.setTimeout(r,90));await settle();
    // A synchronous plugin write in the same native transaction must roll back
    // together with the publication, even when it targets the same garden.
    const inject=(_,event)=>{
        if (event.getProperty('change')?.attribute===key)
            graph.model.execute(new w.mxCellAttributeChange(garden,'unrelated','modified'));
    };
    graph.model.addListener(w.mxEvent.EXECUTE,inject);
    w.document.querySelector('[aria-label="Location visibility"]').value='exact';
    button('Update published pin').click();
    graph.model.removeListener(inject);
    assert.equal(errors.length,1);
    assert.ok(!garden.getAttribute('unrelated') && !garden.getAttribute(key));
    assert.equal(undo.indexOfNextAdd,before);
    errors.length=0;
    w.confirm=()=>{garden.setAttribute('trellis_owner_user_id','other');return true;};
    w.document.querySelector('[aria-label="Location visibility"]').value='exact';
    button('Update published pin').click();
    assert.ok(!garden.getAttribute(key));
    assert.equal(errors.length,1);
    assert.match(errors[0],/access changed/i);
});

test('project Zoom to fits widely separated gardens and holds garden pins below the automatic garden zoom',async t=>{
    const {w,S,ui,map,choose,settle,control}=await canvas(t);
    await choose('Map');
    map.jumpTo({zoom:14,center:[.05,0]});
    await settle();
    w.document.querySelector('.trellis-map-pin[data-kind=project]').click();
    w.document.querySelector('.trellis-map-project-zoom').click();
    await settle();
    const corners=S.entries(ui,()=>true).filter(item=>item.a).flatMap(S.corners).map(map.project);
    assert.equal(corners.length,8);
    const xs=corners.map(p=>p.x);
    assert.ok(Math.abs(Math.min(...xs)-32)<.01 && Math.abs(Math.max(...xs)-968)<.01);
    assert.ok(map.getZoom()<18 && !control.focused());
    assert.equal(w.document.querySelectorAll('.trellis-map-pin[data-kind=garden]:not([inert])').length,2);
    control.dispose();
});

test('read-only pins still offer Zoom to garden',async t=>{
    const {w,graph,garden,control,choose,settle,button}=await canvas(t);
    graph.setEnabled(false);
    await choose('Map');
    const pin=[...w.document.querySelectorAll('.trellis-map-pin')].find(b=>!b.inert && b.node?.item?.cell===garden);
    pin.click();
    const card=w.document.querySelector('.trellis-map-project');
    assert.ok(button('Open garden',card).hidden);
    const action=button('Zoom to garden',card);
    assert.ok(!action.hidden);
    action.click();await settle();
    assert.ok(control.active() && control.focused()===garden);
    control.dispose();
});

test('a two-garden marker restores the original position and zoom facing north',async t=>{
    const {w,graph,control,map,anchor,other,choose,settle,undo}=await canvas(t);
    anchor(other,0);
    const before=undo.history.length;
    await choose('Aerial');
    map.jumpTo({center:[.000001,0],bearing:23});await settle();
    const camera=()=>[map.getCenter().lng,map.getCenter().lat,map.getZoom(),map.getBearing()];
    const saved=camera();
    saved[3]=0;
    const pin=w.document.querySelector('.trellis-map-pin[data-kind=group]');
    pin.click();
    const list=w.document.querySelector('.trellis-pin-list');
    assert.equal(list.querySelectorAll('button').length,2);
    assert.ok(list.querySelector('input').hidden);
    list.querySelectorAll('button')[1].click();
    assert.ok(control.active() && !control.focused());
    w.document.querySelector('.trellis-map-open-garden').click();await settle();
    assert.ok(!control.active());
    assert.equal(graph.getSelectionCell(),other);
    control.returnToMap();await settle();
    assert.ok(control.active());
    assert.ok(camera().every((v,i)=>Math.abs(v-saved[i])<1e-9));
    assert.equal(undo.history.length,before);
    control.dispose();
});

test('one mixed list searches six entries by visible name and parent, restores focus and keeps paths',async t=>{
    const {w,control,map,choose,settle,anchor,other}=await canvas(t);
    anchor(other,0);
    const project=i=>({diagramId:'p'+i,name:'Orchard '+i,available:true,mapGardens:[{lat:0,lng:0}]});
    let count=4;
    w.trellisGardenCommunities={list:async()=>({communities:[{id:'club',name:'Club',joined:true,gardens:[project(1)]}]})};
    w.trellisGardenLibrary={list:async()=>({gardens:Array.from({length:count},(_,i)=>project(i+1))})};
    await choose('Map');map.jumpTo({zoom:11});await settle();
    const group=()=>w.document.querySelector('.trellis-map-pin[data-kind=group]');
    const list=w.document.querySelector('.trellis-pin-list'),search=list.querySelector('input');
    group().click();
    assert.equal(list.querySelectorAll('button').length,5);assert.ok(search.hidden);
    count=5;w.dispatchEvent(new w.Event('online'));await settle();
    group().click();
    assert.equal(list.querySelectorAll('button').length,6);assert.ok(!search.hidden);
    assert.deepEqual([...list.querySelectorAll('strong')].map(e=>e.textContent),['Communities','Projects']);
    search.value='orchard 3';search.dispatchEvent(new w.Event('input'));
    assert.equal(list.querySelectorAll('button').length,1);
    assert.match(list.textContent,/1 of 6/);
    search.value='unassigned city';search.dispatchEvent(new w.Event('input'));
    assert.equal(list.querySelectorAll('button').length,6);
    search.focus();search.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
    assert.equal(w.document.activeElement,list.querySelector('button'));
    w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(w.document.activeElement,group());
    control.dispose();
});

test('large coincident lists keep the last entry searchable without editing or opening the project',async t=>{
    const {w,control,map,choose,settle,undo,anchor,other}=await canvas(t);
    anchor(other,0);
    t.after(()=>{if(w.document)control.dispose();});
    let count;
    w.trellisGardenLibrary={list:async()=>({gardens:Array.from({length:count-1},(_,i)=>({
        diagramId:'p'+i,name:'Group '+(i+2),available:true,mapGardens:[{lat:0,lng:0}]
    }))})};
    const original=undo.history.length;
    count=100;await choose('Map');
    map.jumpTo({center:[0,0],zoom:11});await settle();
    for (count of [100,250]) {
        w.dispatchEvent(new w.Event('online'));await settle();
        const pin=w.document.querySelector('.trellis-map-pin[data-kind=group]');
        assert.equal(pin.nodes.length,count);
        pin.dispatchEvent(new w.MouseEvent('click',{bubbles:true,detail:1}));
        const list=w.document.querySelector('.trellis-pin-list'),search=list.querySelector('input');
        assert.equal(list.querySelectorAll('button').length,count);
        search.value='Group '+count;
        search.dispatchEvent(new w.Event('input'));
        assert.equal(list.querySelector('[role=status]').textContent,'1 of '+count+' locations');
        search.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        assert.equal(w.document.querySelector('.trellis-map-project strong').textContent,search.value);
        assert.ok(w.document.querySelector('.trellis-map-open-garden').hidden);
        w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    }
    assert.equal(undo.history.length,original);
    assert.equal(control.editing(),null);
});

test('graphics loss swaps the engine without closing placement or changing the saved garden',async t=>{
    const {w,control,map,garden,choose,settle,button,undo,S}=await canvas(t);
    const listeners={},levels=[],original=map.on;
    map.on=(event,fn)=>{listeners[event]=fn;original(event,fn);};
    const create=w.TrellisMap.create;
    w.TrellisMap.create=async (host,storage,notice,level)=>{
        levels.push(level);
        const result=await create();
        if (level) result.map={...map};
        return result;
    };
    await choose('Aerial');control.focusCell(garden);await settle();
    const before=garden.getAttribute(S.key),history=undo.history.length;
    button('Edit').click();await settle();
    const form=w.document.querySelector('.trellis-placement-form form');
    const input=form.querySelector('input');
    input.value='draft';
    const camera=[map.getZoom(),map.getCenter().lng,map.getBearing()];
    const timer=w.setTimeout;
    w.setTimeout=(fn,delay,...args)=>timer(fn,delay===2000?0:delay,...args);
    listeners.webglcontextlost();await settle();
    listeners.webglcontextlost();await settle();
    assert.deepEqual(levels,[0,1,2]);
    assert.ok(form.isConnected && input.value==='draft');
    assert.deepEqual([map.getZoom(),map.getCenter().lng,map.getBearing()],camera);
    button('Cancel',form).click();await settle();
    assert.equal(control.focused(),garden);
    assert.equal(undo.history.length,history);
    assert.equal(garden.getAttribute(S.key),before);
    control.dispose();
});

test('an identity switch rejects a delayed directory and invalidates the previous camera',async t=>{
    const {w,graph,control,choose,settle,garden}=await canvas(t);
    let actor='first';
    graph.__trellisUsers.getCurrentUser=()=>({id:actor});
    const pending=Promise.withResolvers();
    w.trellisGardenCommunities={list:()=>actor==='first'?pending.promise:Promise.resolve({communities:[]})};
    await choose('Map');control.focusCell(garden);await settle();
    const old=w.document.querySelector('.trellis-map-host');
    actor='second';
    w.dispatchEvent(new w.Event('trellisUsersSessionChanged'));
    await settle();
    pending.resolve({communities:[{name:'Previous community',id:'private',gardens:[]}]});
    await settle();
    assert.equal(old.isConnected,false);
    assert.ok(!w.document.body.textContent.includes('Previous community'));
    assert.equal(control.focused(),null);
    control.dispose();
});

test('panning reuses the directory, Explore controls, tile coverage and garden previews',async t=>{
    const {w,control,choose,settle,map}=await canvas(t);
    let builds=0,coverage=0;
    const hierarchy=w.TrellisMapHierarchy,build=hierarchy.build;
    hierarchy.build=(...args)=>{builds++;return build(...args);};
    w.TrellisMapStorage.create=()=>({dispose(){},reconcile(){coverage++;}});
    await choose('Aerial');await settle();
    const tree=w.document.querySelector('.trellis-map-explore details');
    const before=[builds,coverage];
    for(let i=1;i<=4;i++){map.jumpTo({center:[i/1e7,0]});await settle();}
    assert.ok(tree?.isConnected);
    assert.deepEqual([builds,coverage],before);
    control.dispose();
});

test('navigation, garden clusters and scale overlays agree on historical visual markers', t => {
    const { w, graph, value, ui } = fixture(t, { plugins: ['Modules_Standalone.js', 'Garden_Scale.js'] });
    const markers = [{ garden_module: '1' }, { trellis_garden_module: '1' }, { module_type: 'garden' }, { label: 'Plain' }];
    const cells = markers.map((attrs, i) => graph.insertVertex(null, 'marker' + i, value(attrs), 0, 0, 290, 230, 'swimlane;module=1;'));
    const nav = w.TrellisSpatial.entries(ui, () => true).map(entry => entry.cell);
    const clusters = graph.__trellisModules.clusters.listGardens();
    for (const [index, cell] of cells.entries()) {
        const garden = index < 3;
        assert.equal(nav.includes(cell), garden);
        assert.equal(clusters.includes(cell), garden);
        assert.equal(w.TrellisGardenScale._test.resolveTargetCellForOverlay(cell), garden ? cell : null);
        const child = graph.insertVertex(cell, 'child' + index, value({ gardenBed: '1' }), 0, 0, 10, 10);
        assert.equal(w.TrellisSpatial.gardenAncestor(graph.model, child), garden ? cell : null);
    }
});
