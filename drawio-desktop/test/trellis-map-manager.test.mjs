// NEW: Exercise the actual native manager with controlled provider responses and saved XML.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {JSDOM} from 'jsdom';
import {mapAccess,createMapManager} from '../src/main/trellis-map-manager.js';
import {inspectDiagram} from '../src/main/trellis-share-protocol.js';
import {allowedMapRequest,mapNetwork,windowsMapCost} from '../src/main/trellis-map-network.js';

function access(id='one',identity='alice') {
    const users=JSON.stringify({usersEnabled:true,users:[{id:'owner',admin:true,portableIdentityId:'alice'}]});
    const point=JSON.stringify({v:1,lng:12.345,lat:42.3,bearing:19});
    const state=inspectDiagram(`<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="${id}" trellis_users_json='${users}'><mxCell parent="0"/></object>
        <object id="garden" garden_module="1" trellis_owner_user_id="owner" trellis_geographic_anchor='${point}'><mxCell vertex="1" parent="1"><mxGeometry width="300" height="400" as="geometry"/></mxCell></object></root></mxGraphModel>`);
    return mapAccess(state,identity,true);
}
test('offline coverage reads the expanded dimensions of a folded saved garden',()=>{
    const point=JSON.stringify({v:1,lng:12,lat:42,bearing:0});
    const state=inspectDiagram(`<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="project"><mxCell parent="0"/></object>
        <object id="g" module_type="garden" trellis_geographic_anchor='${point}'><mxCell collapsed="1" parent="1" vertex="1">
        <mxGeometry width="40" height="20" as="geometry"><mxRectangle width="730" height="625" as="alternateBounds"/></mxGeometry>
        </mxCell></object></root></mxGraphModel>`);
    assert.deepEqual(mapAccess(state,'alice').gardens[0].cell.geometry,{width:730,height:625});
});

async function setup(t,provider,options={}) {
    const base=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-manager-'));
    const providers={aerial:(_point,signal)=>provider(signal),streets:provider,...options};
    let manager=createMapManager(providers);
    let current=true;
    const accepted=access();
    const ctx={identity:'alice',base,current:()=>current,access:async()=>accepted};
    t.after(async()=>{current=false;manager.cancelExpired();await fs.rm(base,{recursive:true,force:true});});
    function restart() {
        current=false;
        manager.cancelExpired();
        manager=createMapManager(providers);
        current=true;
    }
    return {ctx,manager,accepted,restart,request:(method,payload)=>manager.request(ctx,method,payload)};
}
test('device map controls default on and remember independent opt-outs after restart',async t=>{
    const {request,restart}=await setup(t,async()=>assert.fail('Unknown network must pause downloads'));
    const {window:w}=new JSDOM('<body></body>',{runScripts:'outside-only'});
    t.after(()=>w.close());
    w.trellisMapStorage={request};
    for(const name of ['trellis-spatial','trellis-map-storage']) {
        w.eval(await fs.readFile(new URL('../drawio/src/main/webapp/js/'+name+'.js',import.meta.url),'utf8'));
    }
    const panel=w.document.body;
    const loaded=Promise.withResolvers();
    const storage=w.TrellisMapStorage.create({},panel,()=>[],loaded.resolve,()=>true);
    t.after(()=>storage.dispose());
    await loaded.promise;
    const check=name=>panel.querySelector('input[name="'+name+'"]');
    assert.equal(check('streets').checked,true);
    assert.equal(check('aerial').checked,true);
    assert.equal(check('override').checked,false);
    const help=w.document.getElementById(check('override').getAttribute('aria-describedby'));
    assert.match(help.textContent,/data cap/);
    assert.match(help.textContent,/still pause/);
    const changed=new Promise(resolve=>w.addEventListener('trellisOfflineMapsChanged',resolve,{once:true}));
    check('streets').click();
    await changed;
    restart();
    assert.deepEqual((await request('list')).prefs,{streets:false,aerial:true,paused:false,override:false,streetsRadius:0,aerialRadius:0});
    await request('configure',{aerial:false});
    restart();
    assert.deepEqual((await request('list')).prefs,{streets:false,aerial:false,paused:false,override:false,streetsRadius:0,aerialRadius:0});
});
test('native access filters membership, extent, unknown and metered connections, per-project preferences',async t=>{
    assert.throws(()=>access('one','other'),/membership/);
    let calls=0;
    const {request,ctx,manager,accepted}=await setup(t,async()=>{calls++;return null;});
    assert.ok(accepted.gardens.length>0);
    assert.equal(await request('tile',{tile:[19,1,2]}),null);
    await assert.rejects(request('download',{tile:[19,1,2]}));
    await request('configure',{aerial:false,network:'unknown'});
    assert.match((await request('list')).status,/can’t tell if this connection is metered/);
    await request('configure',{network:'metered',override:true});
    assert.match((await request('list')).status,/treats this connection as metered/);
    assert.equal(calls,0);
    const other=await manager.request({...ctx,access:async()=>access('two')},'list');
    assert.equal(other.prefs.aerial,true);
    assert.equal((await request('list')).prefs.aerial,false);
    await request('configure',{paused:true,network:'unmetered'});
    assert.equal(calls,0);
});
test('revocation while fetching cancels publication of bytes and clears download settings',async t=>{
    let send, started;
    const ready=new Promise(resolve=>started=resolve);
    const {request,ctx}=await setup(t,async()=>({max:24,credit:'Example',tile:()=>new Promise(resolve=>{send=resolve;started();})}));
    await request('configure',{streets:false,network:'unmetered'});
    await ready;
    const prior=ctx.access;
    ctx.access=async()=>access('one','other');
    await assert.rejects(request('list'),/membership/);
    send(Buffer.from('forbidden'));
    await new Promise(done=>setTimeout(done,25));
    await assert.rejects(request('resume',{network:'unmetered'}),/membership/);
    assert.ok(!(await fs.readdir(ctx.base,{recursive:true})).some(file=>/\.(png|pbf|json)$/.test(file)));
    ctx.access=prior;
    const data=await request('list');
    assert.equal(data.bytes,0);assert.equal(data.prefs.streets,true);
});
test('first unmetered resume downloads both layers, reuses tiles and respects clear after restart',async t=>{
    let count=0;
    const {accepted,request,restart}=await setup(t,async()=>({max:24,credit:'Example',tile:async()=>{count++;return Buffer.from('test');}}));
    async function wait(){
        for(let i=0;i<200;i++) {
            if((await request('list')).status.includes('checked')) return;
            await new Promise(resolve=>setTimeout(resolve,15));
        }
        assert.fail('refresh did not finish');
    }
    assert.equal(await request('resume',{network:'unmetered'}),true);
    await wait();
    const street=globalThis.TrellisSpatial.tiles(accepted.gardens[0])[0];
    assert.equal((await request('tile',{tile:street,vector:true})).toString(),'test');
    const tile=globalThis.TrellisSpatial.tiles(accepted.gardens[0]).at(-1), first=count;
    assert.ok(first>0);assert.equal((await request('tile',{tile})).toString(),'test');
    await request('resume',{network:'unmetered'});await wait();assert.equal(count,first);
    await request('clear');assert.equal(await request('tile',{tile}),null);
    restart();
    await request('resume',{network:'unmetered'});
    const cleared=await request('list');
    assert.deepEqual(cleared.prefs,{streets:false,aerial:false,paused:false,override:false,streetsRadius:0,aerialRadius:0});
    assert.equal(cleared.bytes,0);
    assert.equal(count,first);
});

const S=globalThis.TrellisSpatial;
test('a project viewer only downloads readable garden cells',()=>{
    const store=JSON.stringify({usersEnabled:true,users:[{id:'reader',portableIdentityId:'alice'}]});
    const garden=(id,owner,lat)=>`<object id="${id}" garden_module="1" trellis_owner_user_id="${owner}" trellis_geographic_anchor='{"v":1,"lat":${lat},"lng":12,"bearing":0}'><mxCell parent="1" vertex="1"><mxGeometry width="100" height="100"/></mxCell></object>`;
    const doc=inspectDiagram(`<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="one" trellis_users_json='${store}'><mxCell parent="0"/></object>
        ${garden('yes','reader',42)}${garden('no','other',45)}</root></mxGraphModel>`);
    assert.deepEqual(mapAccess(doc,'alice',true).gardens.map(g=>g.a.lat),[42]);
});
test('idle footprints survive offline restart, never expand, and preserve wider coverage',async t=>{
    let count=0, online=true;
    const provider=async()=>({max:24,credit:'test',tile:async()=>{count++;return Buffer.from('saved');}});
    const {manager,ctx,accepted,request}=await setup(t,provider,{networkCost:async hint=>hint});
    const bg={...ctx,library:true};
    const controller=new AbortController();
    await manager.initialize(ctx.base,ctx.identity,accepted.projectId);
    await manager.warm(bg,'metered',controller.signal);
    assert.equal(count,0);
    await manager.warm(bg,'unmetered',controller.signal);
    const garden=accepted.gardens[0], cover=S.regional(garden,{});
    assert.equal(count,cover.streets.length+cover.aerial.length);
    const tile=centreTile(garden,'aerial');
    const disk=createMapManager({online:()=>online,networkCost:async()=>online?'unmetered':'offline'});
    online=false;
    assert.equal((await disk.request(bg,'tile',{tile})).toString(),'saved');
    assert.equal((await disk.request(bg,'footprint')).aerial.length,cover.aerial.length);
    const foreground=await request('list',{network:'offline'});
    assert.equal(foreground.prefs.aerialRadius,500);
    assert.equal(foreground.layers.aerial.complete,cover.aerial.length);
    await request('configure',{network:'unmetered',streets:false,aerialRadius:100});
    await settled(request);
    const extra=S.tiles(garden,'aerial',100).find(x=>!cover.aerial.some(y=>String(x)===String(y)));
    assert.ok(extra);
    assert.equal((await request('tile',{tile:extra})).toString(),'saved');
    assert.equal(await manager.request(bg,'tile',{tile:extra}),null);
    const reopened=createMapManager({networkCost:async()=> 'offline'});
    await reopened.request(bg,'footprint');
    assert.equal((await reopened.request(ctx,'tile',{tile:extra})).toString(),'saved');
    await request('clear');
    const previous=count;
    await createMapManager({aerial:provider,streets:provider,networkCost:async()=> 'unmetered'}).warm(bg,'unmetered',controller.signal);
    assert.equal(count,previous);
});
test('opening a project interrupts a pending idle download and does not inherit its run',async t=>{
    const gate=Promise.withResolvers(),started=Promise.withResolvers();
    const {ctx,manager,request}=await setup(t,async()=>({max:24,credit:'example',tile:async()=>{
        started.resolve();await gate.promise;return Buffer.from('late');
    }}),{networkCost:async hint=>hint});
    const work=manager.warm({...ctx,library:true},'unmetered',new AbortController().signal);
    await started.promise;
    const state=await request('status',{network:'offline'});
    gate.resolve();
    await work;
    assert.equal(state.active,false);
    assert.equal((await request('list')).bytes,0);
});
function centreTile(garden,kind) {
    const {lat,lng}=garden.a,z=S.tiles(garden,kind).at(-1)[0],n=2**z;
    return [z,Math.floor((lng+180)/360*n),Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n)];
}
test('both layers start on their centre tile and every window can replay a bounded delta',{timeout:10000},async t=>{
    const gate=Promise.withResolvers(),started=Promise.withResolvers();
    const first={},busy=new Set();
    const provider=kind=>async()=>({max:24,credit:kind,tile:async xyz=>{
        assert.ok(!busy.has(kind));
        busy.add(kind);first[kind]??=xyz;
        if(busy.size===2) started.resolve();
        await gate.promise;
        busy.delete(kind);
        return Buffer.from(kind);
    }});
    const {request,accepted}=await setup(t,provider('streets'),{aerial:provider('aerial'),networkCost:async()=>'unmetered'});
    await request('resume');
    await started.promise;
    const {version:since,epoch}=await request('status');
    gate.resolve();
    const done=await settled(request);
    for(const kind of ['streets','aerial']) {
        assert.deepEqual(first[kind],centreTile(accepted.gardens[0],kind));
        assert.equal(done.layers[kind].state,'complete');
    }
    const delta=await request('status',{since,epoch});
    assert.equal(delta.changes.length,done.layers.streets.complete+done.layers.aerial.complete);
    assert.deepEqual((await request('list',{since,epoch})).changes,delta.changes);
    assert.deepEqual((await request('status',{since:done.version,epoch})).changes,[]);
    assert.equal((await request('status',{since,epoch:'different'})).changes,null);
    await request('clear');
    assert.equal((await request('status',{since,epoch})).changes,null);
});
test('a saved parent is readable during a blocked connection check',{timeout:10000},async t=>{
    const probe=Promise.withResolvers();
    let hold=false;
    const {request,accepted,restart}=await setup(t,async()=>({credit:'Fixture',max:24,tile:async xyz=>
        xyz[0]===centreTile(accepted.gardens[0],'aerial')[0]?null:Buffer.from('parent')}),
        {networkCost:async()=>hold?probe.promise:'unmetered'});
    await request('configure',{streets:false});
    await settled(request);restart();hold=true;
    try {
        const list=await request('list',{cacheFirst:true});
        assert.equal(list.checking,true);
        const tile=centreTile(accepted.gardens[0],'aerial');
        const saved=await request('tile',{tile,composite:true});
        assert.equal(saved.image,null);
        assert.equal(saved.background[0].bytes.toString(),'parent');
        assert.equal(saved.background[0].xyz[0],tile[0]-1);
    } finally {probe.resolve('offline');}
});
test('first missing centre gets its satellite parent before the next detail tile',async t=>{
    const calls=[];
    const {request}=await setup(t,async()=>null,{aerial:undefined,networkCost:async()=>'unmetered',imagery:()=>({
        close(){},async resolve(entry,base) {
            calls.push({xyz:entry.xyz,base});
            return {bytes:base?Buffer.from('satellite'):null,providers:[],errors:[]};
        }
    })});
    await request('configure',{streets:false});
    await settled(request);
    assert.deepEqual(calls.slice(0,3).map(c=>c.base),[false,true,false]);
    assert.ok(S.overlaps(calls[0].xyz,calls[1].xyz));
});
async function settled(request) {
    for(let i=0;i<400;i++) {
        const result=await request('status');
        if(!result.active) return result;
        await new Promise(done=>setTimeout(done,10));
    }
    assert.fail('Download did not settle');
}
test('map session allows only provider methods and tile endpoints',()=>{
    const archive='https://build.protomaps.com/20261214.pmtiles', catalog='https://api.imagery.hotosm.org/stac/search';
    const image='https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/abc-1/tiles/WebMercatorQuad/18/23/38.png?assets=visual';
    assert.ok(allowedMapRequest('GET',archive));
    assert.ok(allowedMapRequest('POST',catalog));
    assert.ok(allowedMapRequest('GET',image));
    for(const url of [catalog,archive+'?extra',archive.replace('https','http'),archive.replace('.com','.com.example.org'),
        image.replace('visual','other'),'https://example.invalid/','file:///tmp/map']) assert.equal(allowedMapRequest('GET',url),false);
    assert.equal(allowedMapRequest('POST',image),false);
});
test('Windows metering uses a bounded hidden native probe and fails closed',async()=>{
    for(const [value,expected] of [['Unrestricted','unmetered'],['Fixed','metered'],['Variable','metered'],['metered','metered'],['Unknown','unknown']]) {
        assert.equal(await windowsMapCost(async(exe,args,options)=>{
            assert.ok(exe.endsWith('powershell.exe'));
            assert.equal(options.windowsHide,true);
            assert.ok(options.timeout>0 && args.includes('-NonInteractive'));
            return {stdout:value+'\r\n'};
        }),expected);
    }
    assert.equal(await windowsMapCost(async()=>{throw Error('Blocked');}),'unknown');
    assert.equal(await mapNetwork(()=>true,async()=>'metered')('unmetered'),'metered');
    assert.equal(await mapNetwork(()=>true,async()=>'unknown')('unmetered'),'unknown');
    assert.equal(await mapNetwork(()=>false,async()=>'unmetered')('unknown'),'offline');
    assert.equal(await mapNetwork(()=>true,null)('unmetered'),'unmetered');
});
test('new project defaults, preview isolation, layer bounds, combined budget and stored radii',async t=>{
    const {manager,ctx,request,accepted,restart}=await setup(t,async()=>null);
    await manager.initialize(ctx.base,ctx.identity,accepted.projectId);
    const initial=await request('list');
    assert.equal(initial.prefs.streetsRadius,10000);
    assert.equal(initial.prefs.aerialRadius,500);
    const small=await request('preview',{streetsRadius:1000,aerialRadius:100});
    assert.ok(small.layers.streets.total<initial.layers.streets.total);
    assert.ok(small.layers.aerial.total<initial.layers.aerial.total);
    assert.equal(small.layers.aerial.estimate,null);
    assert.equal((await request('status')).prefs.streetsRadius,10000);
    assert.equal((await request('preview',{streetsRadius:50000})).skipped,1);
    await assert.rejects(request('configure',{streetsRadius:50000}),/smaller radius/);
    await assert.rejects(request('configure',{aerialRadius:-1}),/Unsupported/);
    await request('configure',{streetsRadius:1000,aerialRadius:100});
    restart();
    const state=await request('list');
    assert.equal(state.prefs.streetsRadius,1000);
    assert.equal(state.prefs.aerialRadius,100);
    const item=accepted.gardens[0], cover=S.regional(item,state.prefs);
    assert.ok(cover.streets.every(t=>t[0]>=6 && t[0]<=15));
    assert.ok(cover.aerial.every(t=>t[0]>=8));
    assert.ok(cover.aerial.at(-1)[0]>15);
    const large={...item,a:{...item.a,lat:74}};
    assert.ok(S.tiles(large,'streets',10000).length<4096);
    assert.ok(S.tiles(large,'aerial',500).length<4096);
    assert.throws(()=>S.regional(large,{streetsRadius:10000,aerialRadius:500}));
    assert.ok(S.regional(large,{streets:false,streetsRadius:10000,aerialRadius:500}).aerial.length);
});
test('unknown cost requires explicit one-time consent, expires on connection change, retains manual pause',async t=>{
    const started=Promise.withResolvers(),finish=Promise.withResolvers();
    let calls=0;
    const {request}=await setup(t,async()=>({credit:'Example',max:24,tile:async()=>{
        calls++;started.resolve();await finish.promise;return Buffer.from('image');
    }}));
    await request('configure',{network:'unknown',paused:true});
    assert.equal((await request('retry')).confirm,true);
    assert.equal(calls,0);
    await request('retry',{once:true});
    await started.promise;
    await request('resume',{network:'unknown',networkChanged:true});
    finish.resolve();
    const stopped=await settled(request);
    assert.equal(stopped.prefs.override,false);
    assert.equal(stopped.prefs.paused,true);
    assert.equal(stopped.layers.streets.complete,0);
    await request('retry',{network:'metered',once:true});
    assert.equal(calls,1);
    await request('retry',{network:'unknown',once:true});
    const done=await settled(request);
    assert.equal(done.layers.streets.state,'complete');
    assert.equal(done.prefs.paused,true);
    assert.equal((await request('retry')).confirm,true);
});
test('one manual download survives Chromium notifications after every tile and a saved pause',async t=>{
    const {window:w}=new JSDOM('<body></body>',{runScripts:'outside-only'});
    t.after(()=>w.close());
    w.navigator.connection=new w.EventTarget();
    const diagnostics=[];
    let probes=0,sources=0,tiles=0;
    const {request,restart}=await setup(t,async signal=>{
        sources++;
        return {credit:'Test',max:24,tile:async()=>{
            if(tiles++) {
                const updated=new Promise(resolve=>w.addEventListener('trellisOfflineMapsChanged',resolve,{once:true}));
                w.navigator.connection.dispatchEvent(new w.Event('change'));
                await updated;
                const state=await request('status');
                assert.equal(state.mode,'manual');
                assert.equal(state.network,'unmetered');
                assert.ok(state.prefs.paused && !signal.aborted);
            }
            return Buffer.alloc(100);
        }};
    },{networkCost:mapNetwork(()=>true,async()=>{probes++;return 'unmetered';}),
        diagnostic:(...args)=>diagnostics.push(args)});
    w.trellisMapStorage={request};
    w.eval(await fs.readFile(new URL('../drawio/src/main/webapp/js/trellis-map-storage.js',import.meta.url),'utf8'));
    const dispose=w.TrellisMapStorage.monitor(()=>true);
    t.after(dispose);
    await request('configure',{paused:true});
    await request('retry');
    const done=await settled(request);
    assert.equal(done.layers.streets.state,'complete');
    assert.equal(done.layers.aerial.state,'complete');
    assert.equal(tiles,done.layers.streets.total+done.layers.aerial.total);
    assert.equal(sources,2);
    // Both serial queues may notify together, sharing one trailing connection check.
    assert.ok(probes>=Math.max(done.layers.streets.total,done.layers.aerial.total));
    assert.equal(done.mode,null);
    assert.match(done.status,/complete.*paused/);
    await request('resume',{networkChanged:true});
    assert.equal((await request('status')).status,done.status);
    assert.deepEqual(diagnostics,[['network','unmetered'],['started','manual'],['completed','complete/complete']]);
    restart();
    const reopened=await request('list');
    assert.ok(reopened.prefs.paused && !reopened.active);
    assert.equal(reopened.layers.streets.complete,done.layers.streets.total);
    assert.equal(reopened.layers.streets.state,'complete');
    assert.equal(sources,2);
});
test('an inconclusive Windows recheck holds new requests until unmetered is confirmed',async t=>{
    const first=Promise.withResolvers(),release=Promise.withResolvers(),confirm=Promise.withResolvers();
    const verifying=Promise.withResolvers(),next=Promise.withResolvers();
    let tiles=0,checks=0,spaceChecks=0,sources=0;
    const {request}=await setup(t,async()=>{
        sources++;
        return {credit:'Test',max:24,tile:async()=>{
            if(++tiles===1){first.resolve();await release.promise;}
            return Buffer.alloc(50);
        }};
    },{
        statfs:async()=>{if(++spaceChecks===2) next.resolve();return {bavail:1000000,bsize:4096};},
        networkCost:async(_hint,changed)=>{
            if(!changed) return 'unmetered';
            if(++checks===1) return 'unknown';
            verifying.resolve();
            return confirm.promise;
        }
    });
    await request('configure',{paused:true,aerial:false});
    await request('retry');
    await first.promise;
    const checking=request('resume',{networkChanged:true});
    await verifying.promise;
    release.resolve();
    await next.promise;
    assert.equal((await request('status')).mode,'manual');
    assert.equal(tiles,1);
    confirm.resolve('unmetered');
    await checking;
    const state=await settled(request);
    assert.equal(sources,1);
    assert.equal(checks,2);
    assert.equal(state.layers.streets.state,'complete');
    assert.equal(tiles,state.layers.streets.total);
});
test('project closure cancels a manual transfer and discards its one-time grant',async t=>{
    const held=Promise.withResolvers(),started=Promise.withResolvers();
    const {request,restart}=await setup(t,async signal=>({credit:'Test',max:24,tile:async()=>{
        started.resolve(signal);await held.promise;return Buffer.alloc(100);
    }}));
    await request('configure',{paused:true,network:'unknown'});
    await request('retry',{once:true});
    const signal=await started.promise;
    await request('resume',{network:'unknown'});
    assert.equal((await request('status')).mode,'manual');
    restart();
    assert.ok(signal.aborted);
    held.resolve();
    assert.equal((await request('retry',{network:'unknown'})).confirm,true);
    assert.equal((await request('status')).layers.streets.complete,0);
});
test('Pause preempts overlapping network checks and Resume skips previously saved tiles',async t=>{
    const held=Promise.withResolvers(),second=Promise.withResolvers(),probe=Promise.withResolvers();
    let probes=0;
    const calls=[];
    const {request}=await setup(t,async signal=>({credit:'Test',max:24,tile:async xyz=>{
        calls.push(xyz.join('/'));
        if(calls.length===2){second.resolve(signal);await held.promise;}
        return Buffer.from('tile');
    }}),{networkCost:async(_hint,changed)=>{
        if(changed){probes++;return probe.promise;}
        return 'unmetered';
    }});
    await request('configure',{paused:true,aerial:false});
    await request('retry');
    const signal=await second.promise;
    const checking=Promise.all(Array.from({length:5},()=>request('resume',{networkChanged:true})));
    assert.equal((await request('status')).layers.streets.complete,1);
    await request('configure',{paused:true});
    assert.ok(signal.aborted);
    assert.equal(probes,1);
    await request('configure',{paused:false});
    probe.resolve('metered');held.resolve();
    await checking;
    const done=await settled(request);
    assert.equal(done.network,'unmetered');
    assert.equal(done.layers.streets.state,'complete');
    assert.equal(calls.length,done.layers.streets.total+1);
    assert.equal(calls.filter(x=>x===calls[0]).length,1);
    assert.equal(done.prefs.paused,false);
});
for(const [network,message] of [['offline',/offline/],['metered',/treats this connection as metered/],['unknown',/can’t tell/]]) {
    test('manual download stops and explains a change to '+network,async t=>{
        const held=Promise.withResolvers(),started=Promise.withResolvers();
        const {request}=await setup(t,async signal=>({credit:'Test',max:24,tile:async()=>{
            started.resolve(signal);await held.promise;return Buffer.alloc(100);
        }}));
        await request('configure',{paused:true,network:'unmetered'});
        await request('retry');
        const signal=await started.promise;
        await request('resume',{networkChanged:true,network});
        held.resolve();
        const stopped=await request('status');
        assert.ok(signal.aborted && !stopped.active && stopped.prefs.paused);
        assert.equal(stopped.layers.streets.complete,0);
        assert.match(stopped.status,message);
        await request('resume',{networkChanged:true,network:'unmetered'});
        const recovered=await request('status');
        assert.equal(recovered.active,false);
        assert.match(recovered.status,/Automatic downloads are paused/);
    });
}
test('low storage stops a manual download before the provider is contacted',async t=>{
    let calls=0;
    const {request}=await setup(t,async()=>{calls++;return null;},{statfs:async()=>({bavail:1,bsize:4096})});
    await request('configure',{paused:true,network:'unmetered'});
    await request('retry');
    const stopped=await settled(request);
    assert.match(stopped.status,/Low disk space/);
    assert.equal(calls,0);
});
test('overlapping gardens download each tile once and no aerial coverage does not block streets',async t=>{
    let count=0;
    const {ctx,accepted}=await setup(t,async()=>null);
    const manager=createMapManager({networkCost:mapNetwork(()=>true,async()=>'unmetered'),
        streets:async()=>({credit:'Protomaps',max:15,tile:async()=>{count++;return Buffer.alloc(1000);}}),
        aerial:async()=>null});
    accepted.gardens.push(structuredClone(accepted.gardens[0]));
    const request=(...args)=>manager.request(ctx,...args);
    await request('resume',{network:'unknown'});
    const state=await settled(request);
    assert.equal(state.layers.streets.total,S.tiles(accepted.gardens[0],'streets').length);
    assert.equal(count,state.layers.streets.total);
    assert.equal(state.layers.streets.bytes,count*1000);
    assert.equal(state.layers.aerial.state,'unavailable');
    const bigger=await request('preview',{streetsRadius:5000});
    assert.equal(bigger.layers.streets.estimate,(bigger.layers.streets.total-count)*1000);
    assert.ok(bigger.layers.streets.estimate>0);
    await request('configure',{paused:true});
});
test('missing locations give actionable status and never contact providers',async t=>{
    const {accepted,request}=await setup(t,async()=>assert.fail('No location'));
    accepted.gardens=[];accepted.unlocated=1;
    await request('resume',{network:'unmetered'});
    assert.match((await request('status')).status,/location and save/);
});
test('the shared panel keeps Pause available, polls active progress and displays completion',async t=>{
    const second=Promise.withResolvers(),release=Promise.withResolvers();
    let tiles=0;
    const {request}=await setup(t,async()=>({credit:'Test',max:24,tile:async()=>{
        if(++tiles===2){second.resolve();await release.promise;}
        return Buffer.alloc(200);
    }}),{networkCost:async()=>'unmetered',aerial:async()=>({credit:'Test',max:24,tile:async()=>Buffer.alloc(200)})});
    await request('configure',{paused:true});
    const {window:w}=new JSDOM('<body></body>',{runScripts:'outside-only'});
    t.after(()=>w.close());
    const polled=Promise.withResolvers();
    w.trellisMapStorage={request:async(method,payload)=>{
        const data=await request(method,payload);
        if(method==='status') polled.resolve(data);
        return data;
    }};
    for(const name of ['trellis-spatial','trellis-map-storage'])
        w.eval(await fs.readFile(new URL('../drawio/src/main/webapp/js/'+name+'.js',import.meta.url),'utf8'));
    const panel=w.document.body, ready=Promise.withResolvers();
    const storage=w.TrellisMapStorage.create({},panel,()=>[],ready.resolve,()=>true);
    t.after(()=>storage.dispose());
    await ready.promise;
    const retry=panel.querySelector('[name=retry]'),pause=panel.querySelector('[name=pause]');
    assert.equal(pause.textContent,'Resume');
    await retry.onclick();
    await second.promise;
    assert.equal(retry.textContent,'Downloading…');
    assert.ok(retry.disabled && !pause.disabled);
    assert.equal(pause.textContent,'Pause');
    assert.equal((await polled.promise).layers.streets.complete,1);
    release.resolve();
    await settled(request);
    for(let i=0;i<100 && retry.disabled;i++) await new Promise(resolve=>setTimeout(resolve,30));
    assert.ok(!retry.disabled);
    assert.equal(retry.textContent,'Download now');
    assert.equal(pause.textContent,'Resume');
    assert.match(panel.querySelector('[role=status]').textContent,/complete.*paused/);
    assert.ok([...panel.querySelectorAll('progress')].every(p=>p.max===p.value));
});
test('device controls preview before applying, confirm once and show small downloads in KB',async t=>{
    const {request}=await setup(t,async()=>({credit:'Example',max:24,tile:async()=>Buffer.alloc(100)}));
    const {window:w}=new JSDOM('<body></body>',{runScripts:'outside-only'});
    t.after(()=>w.close());
    w.trellisMapStorage={request};
    let confirmations=0;
    w.confirm=()=>{confirmations++;return true;};
    for(const name of ['trellis-spatial','trellis-map-storage'])
        w.eval(await fs.readFile(new URL('../drawio/src/main/webapp/js/'+name+'.js',import.meta.url),'utf8'));
    const panel=w.document.body, ready=Promise.withResolvers();
    const storage=w.TrellisMapStorage.create({},panel,()=>[],ready.resolve,()=>true);
    t.after(()=>storage.dispose());
    await ready.promise;
    const select=panel.querySelector('[name=streetsRadius]'), apply=panel.querySelector('[name=apply]');
    select.value='50000';await select.onchange();
    assert.equal(apply.disabled,true);
    assert.match(panel.querySelector('.map-preview').textContent,/4,096/);
    select.value='1000';await select.onchange();
    assert.equal(apply.disabled,false);
    assert.equal((await request('status')).prefs.streetsRadius,0);
    await apply.onclick();
    assert.equal((await request('status')).prefs.streetsRadius,1000);
    await panel.querySelector('[name=retry]').onclick();
    assert.equal(confirmations,1);
    assert.equal((await settled(request)).prefs.override,false);
    await panel.querySelector('[name=pause]').onclick();
    assert.match(panel.querySelector('dd').textContent,/^[1-9].* KB$/);
    assert.ok(Array.from(panel.querySelectorAll('progress')).every(p=>p.value===p.max));
});
