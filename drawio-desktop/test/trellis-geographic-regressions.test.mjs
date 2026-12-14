import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,read} from './helpers/garden-structures-harness.cjs';
import {JSDOM} from 'jsdom';

test('native zoom, irrigation sessions and direct model edits respect the active garden',async t=>{
    const {graph:m,ui,w:win,garden:a}=fixture(t,{plugins:['Garden_Scale.js','Garden_Irrigation_Planner.js']});
    const b=m.insertVertex(null,'b',a.value.cloneNode(true),1200,40,400,400,'module=1;');
    for(const [cell,lng] of [[a,0],[b,.00008]])cell.setAttribute('trellis_geographic_anchor',JSON.stringify({v:1,lng,lat:0,bearing:0}));
    m.setSelectionCell(a); win.ResizeObserver=class{observe(){}disconnect(){}};
    m.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo'};
    for(const k of ['clientWidth','clientHeight'])Object.defineProperty(m.container,k,{value:k==='clientWidth'?1000:700});
    win.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
    win.eval(read('js/trellis-spatial.js'));win.eval(read('js/trellis-geographic.js'));let z=1,x=0;
    const events={};
    const map={on(k,fn){events[k]=fn},jumpTo(o){if(o.center)x=o.center[0];if(o.zoom!=null)z=o.zoom;events.move?.()},getCenter:()=>({lng:x,lat:0}),project:([lng,lat])=>({x:500+(lng-x)*11131949,y:350-lat*11131949}),getZoom:()=>z,getBearing:()=>0,resize(){}};
    let mounts=0;win.TrellisMap={create:async()=>{mounts++;return {map,dispose(){},setMode(){}}}}; // CHANGE
    win.TrellisMapStorage={create:()=>({dispose(){},reconcile(){}})};
    m.lazyZoom=()=>assert.fail('native fast zoom bypassed the map'); // NEW
    const metadata=m.getDefaultParent(); // NEW
    const driver=win.TrellisGeographic.install(ui),holder=win.document.createElement('div');driver.mount(holder);
    const settle=()=>new Promise(r=>setTimeout(r,80));
    try {
        await settle();holder.querySelectorAll('button')[1].click();await settle();
        assert.equal(driver.editing()?.id,a.id);
        assert.ok(m.getDefaultParent()===metadata,'Editing must preserve the document metadata layer'); // NEW
        const inserted=m.insertVertex(metadata,'geo-insert','',50,50,10,10);
        assert.ok(inserted.parent===a,'Insertion still targets the selected garden');
        m.zoomTo(1.5);await settle();
        assert.ok(Math.abs(win.TrellisSpatial.scale(0,z)-1.5)<1e-5);
        assert.ok(Math.abs(m.view.scale-1.5)<1e-5);
        m.lazyZoom(true,true,0,1.25);await settle();
        assert.ok(Math.abs(m.view.scale-1.875)<1e-5);
        const initialMounts=mounts; // NEW
        let points=[{lat:0,lng:0,visibility:'exact'}];
        const community={id:'one',name:'Nearby',joined:true,lastSync:123,mapStatus:'offline'};
        win.trellisGardenCommunities={list:async()=>({states:[community.mapStatus],communities:[{
            ...community,gardens:[{diagramId:'remote',name:'Remote orchard',joined:false,mapPreviews:points}]
        }]})};
        const refresh=async()=>{win.dispatchEvent(new win.Event('online'));await settle();};
        const pins=()=>[...win.document.querySelectorAll('.trellis-map-pin')].map(p=>p.title);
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
        assert.equal(driver.editing(),a);
        win.console.log=()=>{};
        const irr=m.__trellisIrrigationPlanner;
        await irr.openIrrigationMode(a,{preserveViewport:true});
        driver.focusCell(b);await settle();
        assert.equal(driver.editing()?.id,b.id);
        assert.equal(irr.isIrrigationModeActive(a),false);
        const old=a.geometry, other=b.geometry;
        m.model.beginUpdate();
        try {m.model.setGeometry(b,other.clone());m.model.setGeometry(a,old.clone());}
        finally {m.model.endUpdate();}
        assert.equal(a.geometry===old,true);
        assert.equal(b.geometry===other,true);
    } finally {driver.dispose();}
});

test('oversized gardens never suppress later gardens and mixed zoom uses the available parent',async t=>{
    const {window:w}=new JSDOM('<body>',{runScripts:'outside-only'});t.after(()=>w.close());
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
