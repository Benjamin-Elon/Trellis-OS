import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,read} from './helpers/garden-structures-harness.cjs';
import {JSDOM} from 'jsdom';
import {directoryRenderer} from './helpers/geographic-directory-render.mjs';

test('Zoom to uses only published positions and limits approximate garden zoom',async t=>{
    const render=directoryRenderer(t);
    for(const visibility of ['approximate','exact']) {
        const point={lng:-73.8,lat:42.6,visibility};
        await render({id:'area',name:'Area',gardens:[{diagramId:'remote',name:'Shared',joined:false,mapPreviews:[point]}]},point);
    }
});

test('garden previews freeze the light export colors without allowing other SVG dependencies', t => {
    const {w}=fixture(t, {plugins:['Garden_Scale.js']});
    w.eval(read('js/trellis-content-policy.js'));
    w.eval(read('js/trellis-field-runtime.js'));
    const policy=w.TrellisContentPolicy;
    const xml='<svg xmlns="http://www.w3.org/2000/svg" width="161" height="101"><path d="M0 0H160V23H0Z" '+
        'style="fill: light-dark(#ffffff, var(--ge-dark-color, #121212)); stroke: light-dark(rgb(0, 0, 0), rgb(255, 255, 255));"/></svg>';
    const parse=()=>new w.DOMParser().parseFromString(xml,'image/svg+xml').documentElement;
    const source=svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new w.XMLSerializer().serializeToString(svg));
    assert.throws(()=>policy.validateSvg(parse()),{code:'INVALID_IMAGE'});
    for (const dark of [false,true]) {
        w.mxUtils.preferDarkColor=dark;
        const svg=parse();
        w.TrellisFieldRuntime.normalizePreviewColors(svg);
        assert.equal(svg.firstElementChild.style.fill,'#ffffff');
        assert.equal(svg.firstElementChild.style.stroke,'rgb(0, 0, 0)');
        const uri=source(svg);
        assert.equal(policy.imageSource(uri),uri);
        assert.equal(policy.diagnostics().length,0);
    }
    const unsafe=parse();
    unsafe.firstElementChild.setAttribute('filter','url(https://example.invalid/filter.svg#x)');
    w.TrellisFieldRuntime.normalizePreviewColors(unsafe);
    assert.equal(policy.imageSource(source(unsafe)),null);
    assert.equal(policy.diagnostics()[0].code,'INVALID_IMAGE');
});

test('starter setup defers geographic mode across login and preference changes without altering preferences', async t => {
    const { graph, ui, w, garden } = fixture(t, { plugins: ['Garden_Scale.js'] });
    const file = { __trellisStarterSetup: {} };
    ui.getCurrentFile = () => file;
    graph.model.remove(garden);
    graph.__trellisUsers = { isEnabled: () => false, getDiagramKey: () => 'new-project' };
    w.eval(read('js/trellis-spatial.js'));
    w.eval(read('js/trellis-map-hierarchy.js'));w.eval(read('js/trellis-geographic-core.js'));w.eval(read('js/trellis-geographic-renderer.js'));w.eval(read('js/trellis-geographic.js'));
    const appearance = w.TrellisPreferences.install(ui).bucket('appearance', [], { global: true });
    appearance.patch({ canvasView: 'Map' });
    const driver = w.TrellisGeographic.install(ui);
    t.after(() => driver.dispose());
    await Promise.resolve();
    assert.equal(driver.active(), false);
    w.dispatchEvent(new w.Event('trellisUsersSessionChanged'));
    appearance.patch({ canvasView: 'Aerial' });
    await Promise.resolve();
    assert.equal(driver.active(), false);
    assert.equal(appearance.read('canvasView'), 'Aerial');
    assert.equal(w.document.querySelector('.trellis-map-host'), null);
    const inserted = graph.addCells([garden], graph.getDefaultParent());
    assert.equal(inserted[0], garden);
    assert.equal(graph.model.contains(garden), true);
    assert.equal(graph.getDefaultParent(), garden.parent);
});

test('native zoom, irrigation sessions and direct model edits stay isolated from map browsing',async t=>{
    const {graph:m,ui,w:win,garden:a}=fixture(t,{plugins:['Garden_Scale.js','Garden_Irrigation_Planner.js']});
    const b=m.insertVertex(null,'b',a.value.cloneNode(true),1200,40,400,400,'module=1;');
    for(const [cell,lng] of [[a,0],[b,.00008]])cell.setAttribute('trellis_geographic_anchor',JSON.stringify({v:1,lng,lat:0,bearing:0}));
    m.setSelectionCell(a); win.ResizeObserver=class{observe(){}disconnect(){}};
    m.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo'};
    for(const k of ['clientWidth','clientHeight'])Object.defineProperty(m.container,k,{value:k==='clientWidth'?1000:700});
    win.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
    win.eval(read('js/trellis-spatial.js'));win.eval(read('js/trellis-map-hierarchy.js'));win.eval(read('js/trellis-geographic-core.js'));win.eval(read('js/trellis-geographic-renderer.js'));win.eval(read('js/trellis-geographic.js'));let z=1,x=0;
    const events={};
    const map={on(k,fn){events[k]=fn},jumpTo(o){if(o.center)x=o.center[0];if(o.zoom!=null)z=o.zoom;events.move?.()},getCenter:()=>({lng:x,lat:0}),project:([lng,lat])=>({x:500+(lng-x)*11131949,y:350-lat*11131949}),getZoom:()=>z,getBearing:()=>0,resize(){}};
    let mounts=0;win.TrellisMap={create:async()=>{mounts++;return {map,dispose(){},setMode(){}}}}; // CHANGE
    win.TrellisMapStorage={create:()=>({dispose(){},reconcile(){}})};
    m.lazyZoom=()=>assert.fail('native fast zoom bypassed the map'); // NEW
    const metadata=m.getDefaultParent(); // NEW
    const driver=win.TrellisGeographic.install(ui),holder=win.document.createElement('div');driver.mount(holder);
    // Let directory promises settle and their requested render run, even on busy workers.
    const settle=()=>new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve)));
    try {
        await settle();holder.querySelectorAll('button')[1].click();await settle();
        assert.equal(driver.editing(),null);
        assert.equal(driver.focused(),null);
        assert.ok(m.getDefaultParent()===metadata,'Editing must preserve the document metadata layer'); // NEW
        const inserted=m.insertVertex(metadata,'geo-insert','',50,50,10,10);
        assert.ok(!inserted?.parent,'No insertion target in Explore');
        m.zoomTo(1.5);await settle();
        assert.ok(Math.abs(win.TrellisSpatial.scale(0,z)-1.5)<1e-5);
        assert.equal(m.view.scale,1);
        m.lazyZoom(true,true,0,1.25);await settle();
        assert.ok(Math.abs(win.TrellisSpatial.scale(0,z)-1.875)<1e-5);
        const initialMounts=mounts; // NEW
        let points=[{lat:0,lng:0,visibility:'exact'}];
        const community={id:'one',name:'Nearby',joined:true,lastSync:123,mapStatus:'offline'};
        win.trellisGardenCommunities={list:async()=>({states:[community.mapStatus],communities:[{
            ...community,gardens:[{diagramId:'remote',name:'Remote orchard',joined:false,mapPreviews:points}]
        }]})};
        const refresh=async()=>{win.dispatchEvent(new win.Event('online'));await settle();};
        const pins=()=>[...win.document.querySelectorAll('.trellis-map-pin')].flatMap(p=>p.nodes.map(n=>n.name));
        await refresh();
        assert.match(win.document.querySelector('.trellis-map-credit').textContent,/Offline.*Last synced/);
        assert.match(win.document.querySelector('.trellis-map-explore').textContent,/View published location/);
        assert.ok(pins().some(name=>name.includes('Remote orchard')));
        let finish;
        const list=win.trellisGardenCommunities.list;
        win.trellisGardenCommunities.list=()=>new Promise(resolve=>{finish=resolve;});
        const oldListing=await list();
        await refresh();
        assert.match(win.document.querySelector('.trellis-map-credit').textContent,/Updating locations/);
        points=[];community.mapStatus='current';win.trellisGardenCommunities.list=list;
        await refresh();
        finish(oldListing);await settle();
        assert.ok(!pins().some(name=>name.includes('Remote orchard')));
        assert.doesNotMatch(win.document.querySelector('.trellis-map-explore').textContent,/View published location/);
        win.dispatchEvent(new win.Event('trellisUsersSessionChanged')); // NEW: same actor and document.
        win.dispatchEvent(new win.Event('trellisUsersStoreChanged'));
        await settle();
        assert.equal(mounts,initialMounts,'A harmless membership refresh must preserve the map');
        assert.equal(driver.editing(),null);
        win.console.log=()=>{};
        const irr=m.__trellisIrrigationPlanner;
        await irr.openIrrigationMode(a,{preserveViewport:true});
        driver.focusCell(b);await settle();
        assert.ok(driver.focused()===b);
        assert.equal(irr.isIrrigationModeActive(a),false);
        const old=a.geometry, other=b.geometry;
        m.model.beginUpdate();
        try {m.model.setGeometry(b,other.clone());m.model.setGeometry(a,old.clone());}
        finally {m.model.endUpdate();}
        assert.equal(a.geometry===old,true);
        assert.equal(b.geometry===other,true);
        const appearance=win.TrellisPreferences.install(ui).bucket('appearance',[],{global:true});
        const pin = {trellis_geographic_anchor:JSON.stringify({v:1,lng:0,lat:0,bearing:25})};
        win.TrellisLocationEditor = {create:() => ({validate(){}, attributes:()=>pin, dispose(){}, render(){}})};
        let draft;
        m.__trellisSettings = {createGarden(point,options) { draft = options; return true; }};
        for(const name of ['Map','Aerial']){
            Array.from(holder.querySelectorAll('button')).find(btn=>btn.textContent===name).click();
            driver.focusCell(b); await settle();
            map.jumpTo({center:[.000081,0],zoom:22}); await settle();
            const before=[x,z];
            const opened=driver.inDiagram(()=>{
                assert.equal(driver.active(),false);
                return a;
            });
            assert.equal(opened,a);
            assert.equal(driver.returnView(),name);
            assert.equal(appearance.read('canvasView'),name);
            win.dispatchEvent(new win.Event('trellisUsersStoreChanged'));
            assert.equal(driver.active(),false);
            driver.returnToMap(b);await settle();
            assert.ok(Math.abs(x-before[0])<1e-10 && z===before[1]);
            assert.equal(driver.editing(),null);
            assert.equal(driver.returnView(),null);
            for (const created of [null, a]) {
                draft = null;
                m.clearSelection();
                driver.createModule('garden');
                const form = win.document.querySelector('.trellis-map-explore form');
                assert.equal(form.querySelector('[type=submit]').textContent,'Continue');
                form.querySelector('[type=submit]').click();
                assert.equal(draft.location,pin);
                assert.equal(driver.returnView(),name);
                // The nested location picker owns a separate camera. A temporary
                // layer choice must leave the wizard's original return trip intact.
                const originalMap=win.TrellisMap, originalStorage=win.TrellisMapStorage;
                const originalGestures=win.TrellisGestures;
                const layers=[];
                win.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
                win.HTMLDialogElement.prototype.close=function(){this.open=false;};
                win.TrellisGestures={install:()=>({dispose(){}})};
                win.TrellisMapStorage={create:()=>({dispose(){},reconcile(){},streetZoom:()=>0,maxZoom:()=>6}),renderCredits(){}};
                win.TrellisMap={create:async()=>({map:{...map,on(){},jumpTo(){}},setMode:value=>layers.push(value),dispose(){}})};
                const nested=driver.pickLocation({name:'Draft',check(){},signal:new win.AbortController().signal,
                    mount:()=>({point:{lat:0,lng:0},validate(){},render(){},snapshot:()=>pin,dispose(){}})});
                await settle();
                const buttons=[...win.document.querySelectorAll('.trellis-explore-picker button')];
                const other=name==='Map'?'Aerial':'Map';
                buttons.find(node=>node.textContent===other).click();
                buttons.find(node=>node.textContent===(created?'Use this location':'Cancel')).click();
                assert.equal(await nested,created?pin:null);
                assert.deepEqual(layers,[name,other]);
                assert.equal(driver.returnView(),name);
                assert.equal(appearance.read('canvasView'),name);
                win.TrellisMap=originalMap; win.TrellisMapStorage=originalStorage; win.TrellisGestures=originalGestures;
                draft.onClose(created);
                await settle();
                assert.equal(driver.editing(),null);
                assert.equal(m.getSelectionCount(),0);
                assert.equal(appearance.read('canvasView'),name);
                if (!created) assert.ok(Math.abs(x-before[0])<1e-10 && z===before[1]);
            }
            driver.inDiagram(()=>a);
            driver.returnToMap(a); await settle();
            assert.equal(driver.editing(),null);
        }
        const beforeFailure=[x,z];
        driver.inDiagram(()=>{throw new Error('Workspace unavailable');});
        await settle();
        assert.ok(driver.active() && !driver.editing());
        assert.ok(Math.abs(x-beforeFailure[0])<1e-10 && z===beforeFailure[1]);
        assert.match(win.document.querySelector('.trellis-map-notice').textContent,/Workspace unavailable/);
        const interaction=win.Trellis.interactionModes;
        let finishPrompt, opened=false;
        win.Trellis.interactionModes={getActive:()=>true,closeActiveAsync:()=>new Promise(resolve=>{finishPrompt=resolve;})};
        const pending=driver.inDiagram(()=>{opened=true;return b;});
        driver.inDiagram(()=>{opened=true;return b;});
        finishPrompt(false); await pending; await settle();
        win.Trellis.interactionModes=interaction;
        assert.equal(opened,false);
        assert.equal(driver.editing(),null);
        driver.inDiagram(()=>b);
        driver.openGarden(b,()=>assert.fail('located garden must return to Aerial'));
        await settle();
        assert.equal(driver.editing(),null);
        driver.inDiagram(()=>b);
        holder.querySelector('button').click();
        assert.equal(driver.returnView(),null);
        assert.equal(appearance.read('canvasView'),'Diagram');
    } finally {driver.dispose();}
});

test('project details, keyboard dismissal, reversible fades and reduced motion',async t=>{
    const {graph,ui,w,garden}=fixture(t,{plugins:['Garden_Scale.js']});
    garden.setAttribute('trellis_geographic_anchor',JSON.stringify({v:1,lng:0,lat:0,bearing:0}));
    graph.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo'};
    Object.defineProperties(graph.container,{clientWidth:{value:1000},clientHeight:{value:700}});
    w.ResizeObserver=class{observe(){}disconnect(){}};
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
    w.eval(read('js/trellis-spatial.js'));w.eval(read('js/trellis-map-hierarchy.js'));w.eval(read('js/trellis-geographic-core.js'));w.eval(read('js/trellis-geographic-renderer.js'));w.eval(read('js/trellis-geographic.js'));
    const events={},frames=new Map();
    let ticket=0,z=0,reduced=false,animation;
    w.requestAnimationFrame=fn=>{frames.set(++ticket,fn);return ticket;};
    w.cancelAnimationFrame=id=>frames.delete(id);
    w.matchMedia=()=>({matches:reduced});
    function frame(time) {
        const callbacks=[...frames.values()];frames.clear();
        for (const fn of callbacks) fn(time);
    }
    const map={on(name,fn){events[name]=fn;},resize(){},getCenter:()=>({lng:0,lat:0}),
        project:()=>({x:500,y:350}),getZoom:()=>z,getBearing:()=>0,
        jumpTo(opts){z=opts.zoom;events.move();},easeTo(opts){animation=opts;this.jumpTo(opts);}};
    w.TrellisMap={create:async()=>({map,dispose(){},setMode(){}})};
    w.TrellisMapStorage={create:()=>({dispose(){},reconcile(){}})};
    w.TrellisProjectLocation={read:()=>({city:{city_name:'Ithaca',region_name:'NY'}})};
    w.eval(read('js/trellis-project-access.js'));
    w.trellisGardenLibrary={list:async()=>({gardens:[{diagramId:'demo',name:'Hill Farm',projectOwnership:1,accessRole:'gardener'}]})};
    w.trellisGardenCommunities={list:async()=>({communities:[{id:'one',name:'Area',gardens:[
        {diagramId:'demo',joined:true,description:'Apples <b>and</b> pears'}
    ]}]})};
    graph.setEnabled(false); // Read-only pins offer geographic zoom.
    const driver=w.TrellisGeographic.install(ui),holder=w.document.createElement('div');
    driver.mount(holder);
    const query=selector=>w.document.querySelector(selector),pin=()=>query('[data-kind=project]');
    try {
        await new Promise(resolve=>setImmediate(resolve));
        holder.querySelectorAll('button')[1].click();
        await new Promise(resolve=>setImmediate(resolve));frame(0);
        const expanded=z;
        map.jumpTo({zoom:16});frame(10);frame(120);
        const trigger=pin();
        assert.equal(Number(trigger.style.opacity),.5);
        assert.equal(driver.editing(),null);
        map.jumpTo({zoom:expanded});frame(140);
        assert.ok(Number(trigger.style.opacity)<.5 && Number(trigger.style.opacity)>0);
        map.jumpTo({zoom:16});frame(160);frame(400);
        assert.equal(pin(),trigger);
        assert.equal(trigger.style.opacity,'1');
        assert.equal(trigger.hasAttribute('title'),false);
        trigger.click();
        const card=query('.trellis-map-project');
        assert.equal(card.id,trigger.getAttribute('aria-controls'));
        assert.equal(card.inert,false);
        assert.equal(card.querySelector('strong').textContent,'Hill Farm');
        assert.match(card.textContent,/Apples <b>and<\/b> pears.*Ithaca, NY.*1 garden/);
        assert.equal(card.querySelector('b'),null);
        assert.equal(w.document.activeElement,card.querySelector('.trellis-map-project-zoom'));
        w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        assert.equal(w.document.activeElement,trigger);
        assert.equal(card.inert,true);
        trigger.click();trigger.click();
        assert.equal(card.inert,true);
        trigger.click();w.document.body.click();
        assert.equal(card.inert,true);
        trigger.click();card.querySelector('.trellis-map-project-zoom').click();
        assert.equal(animation.duration,450);
        const fitted=animation.zoom;
        const scale=w.TrellisSpatial.scale(0,fitted);
        assert.ok(Math.abs(Math.max(garden.geometry.width*scale/936,garden.geometry.height*scale/636)-1)<1e-6);
        frame(410);frame(520);
        assert.equal(trigger.inert,true);
        assert.equal(driver.editing(),null);
        frame(650);
        assert.equal(pin(),null);
        assert.equal(driver.editing(),null);
        query('[data-kind=garden]').click();card.querySelector('.trellis-map-project-zoom').click();frame(655);
        assert.equal(animation.zoom,fitted);
        assert.ok(driver.focused()===garden && !driver.editing());
        reduced=true;animation=null;
        map.jumpTo({zoom:16});frame(660);
        assert.equal(pin().style.opacity,'1');
        pin().click();query('.trellis-map-project-zoom').click();frame(670);
        assert.equal(animation,null);
        assert.equal(pin(),null);
        assert.equal(driver.editing(),null);
        query('[data-kind=garden]').click();card.querySelector('.trellis-map-project-zoom').click();frame(680);
        assert.ok(driver.focused()===garden && !driver.editing());
        map.jumpTo({zoom:16});frame(690);
        const choices=query('.trellis-map-access');
        assert.equal(choices.value,'all');
        assert.match(pin().getAttribute('aria-label'),/Gardener/);
        choices.value='owner'; choices.dispatchEvent(new w.Event('change')); frame(700);
        assert.equal(pin(),null);
        assert.equal(query('.trellis-map-explore [data-key=current]'),null);
        choices.value='gardener'; choices.dispatchEvent(new w.Event('change')); frame(710);
        assert.match(pin().textContent,/Gardener/);
        assert.match(query('.trellis-map-explore [data-key=current] summary').textContent,/Gardener/);
    } finally {driver.dispose();}
});

test('tile consumers share work, discard cancelled requests and forget a previous session',async t=>{
    const {window:w}=new JSDOM('<body>',{runScripts:'outside-only'});
    t.after(()=>w.close());
    w.eval(read('js/trellis-spatial.js'));w.eval(read('js/trellis-map-storage.js'));
    const gate=Promise.withResolvers(),started=Promise.withResolvers(),ready=Promise.withResolvers();
    let reads=0,access=true;
    w.trellisMapStorage={request:async method=>{
        if(method==='list') return {packs:[],prefs:{},credits:[],version:1,bytes:0};
        reads++;started.resolve();await gate.promise;return null;
    }};
    const garden={a:{lng:12,lat:45},cell:{geometry:{width:100,height:200}}};
    const tile=w.TrellisSpatial.tiles(garden,'aerial').at(-1);
    const store=w.TrellisMapStorage.create({},w.document.body,()=>[garden],change=>{
        if(change.changes===null) ready.resolve();
    },()=>access);
    t.after(()=>store.dispose());
    await ready.promise;
    const controller=new w.AbortController();
    const one=store.read(tile,controller.signal),two=store.read(tile);
    await started.promise;controller.abort();gate.resolve();
    await Promise.all([one,two]);
    await store.read(tile);
    assert.equal(reads,1);
    access=false;store.reconcile();
    assert.equal(await store.read(tile),null);
    access=true;store.reconcile();
    await store.read(tile);
    assert.equal(reads,2);
    const other=w.TrellisSpatial.tiles(garden,'aerial')[0];
    const abandoned=new w.AbortController();
    const stale=store.read(other,abandoned.signal);
    abandoned.abort();
    await stale;
    const before=reads;
    await store.read(other);
    assert.equal(reads,before+1);
});

test('library tiles are shared across zoom reads, refreshed by layer and dropped on directory loss',async t=>{
    const {window:w}=new JSDOM('<body></body>',{runScripts:'outside-only'});
    t.after(()=>w.close());
    w.eval(read('js/trellis-spatial.js'));w.eval(read('js/trellis-map-storage.js'));
    const tile=[16,11,12],street=[15,5,6],calls=[];
    const ready=Promise.withResolvers();
    let change,version=1;
    w.trellisMapStorage={
        onLibraryChange(fn){change=fn;return ()=>{change=null;};},
        request:async(method,input)=>{
            if(method==='list') return {packs:[],prefs:{},credits:[],version:1,bytes:0};
            if(method==='footprint') return {aerial:[tile],streets:[street],credits:['fixture'],epoch:'garden',
                version,changes:version===1?null:[{kind:'streets',xyz:street}]};
            assert.equal(method,'libraryTile');
            assert.equal(input.projectId,'joined');
            calls.push(input.vector?'street':'aerial');
            return input.vector?Uint8Array.of(version):{image:Uint8Array.of(version),opaque:true};
        }
    };
    const store=w.TrellisMapStorage.create({},w.document.body,()=>[],()=>{if(store.credits().includes('fixture')) ready.resolve();},()=>true);
    store.directory([{diagramId:'joined',available:true,mapGardens:[{lat:0,lng:0}]},
        {diagramId:'pin',available:true,mapPreviews:[{lat:0,lng:0}]}],'here');
    await ready.promise;
    const image=await store.read(tile);
    structuredClone(image,{transfer:[image]});
    assert.equal(new Uint8Array(await store.read(tile))[0],1);
    assert.equal(new Uint8Array(await store.streets(street))[0],1);
    version++;await change('joined');
    assert.equal(new Uint8Array(await store.streets(street))[0],2);
    assert.equal(new Uint8Array(await store.read(tile))[0],1);
    assert.deepEqual(calls,['aerial','street','street']);
    store.directory([],'here');
    assert.equal(await store.read(tile),null);
    assert.equal(await store.streets(street),null);
    store.dispose();assert.equal(change,null);
});

test('oversized gardens never suppress later gardens and mixed zoom uses the available parent',async t=>{
    const {window:w}=new JSDOM('<body>',{runScripts:'outside-only'});t.after(()=>w.close());
    // This fixture returns no tile bytes, so only the compositor's initial context is needed.
    w.HTMLCanvasElement.prototype.getContext=type=>type==='2d'?{}:null;
    w.eval(read('js/trellis-spatial.js'));w.eval(read('js/trellis-map-storage.js'));
    w.TrellisPreferences={install:()=>({bucket:()=>({read:()=>false})})};
    const calls=[];
    w.trellisMapStorage={request:async(m,p)=>{if(m==='tile')calls.push(p.tile.join('/'));return m==='list'?{packs:[],bytes:0}:null}};
    const small={a:{lng:10,lat:60},cell:{geometry:{width:100,height:200}}},equator={...small,a:{lat:0,lng:10}},big={a:{lng:0,lat:0},cell:{geometry:{width:1e6,height:1e6}}};
    const s=w.TrellisSpatial.tiles(small).at(-1);
    const ctl=w.TrellisMapStorage.create({},w.document.body,()=>[big,small,equator],()=>{},()=>true);
    try {
        assert.equal(ctl.maxZoom(),19);
        await ctl.read([s[0]+1,2*s[1],2*s[2]]);
        assert.ok(calls.includes(s.join('/')));
    } finally {ctl.dispose();}
});
