// NEW: Exercise the actual native manager with controlled provider responses and saved XML.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {mapAccess,createMapManager} from '../src/main/trellis-map-manager.js';
import {inspectDiagram} from '../src/main/trellis-share-protocol.js';

function access(id='one',identity='alice') {
    const users=JSON.stringify({usersEnabled:true,users:[{id:'owner',admin:true,portableIdentityId:'alice'}]});
    const point=JSON.stringify({v:1,lng:12.345,lat:42.3,bearing:19});
    const state=inspectDiagram(`<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="${id}" trellis_users_json='${users}'><mxCell parent="0"/></object>
        <object id="garden" garden_module="1" trellis_owner_user_id="owner" trellis_geographic_anchor='${point}'><mxCell vertex="1" parent="1"><mxGeometry width="300" height="400" as="geometry"/></mxCell></object></root></mxGraphModel>`);
    return mapAccess(state,identity,true);
}
async function setup(t,provider) {
    const base=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-manager-'));
    const manager=createMapManager({aerial:provider,streets:provider});
    let current=true;
    const accepted=access();
    const ctx={identity:'alice',base,current:()=>current,access:async()=>accepted};
    t.after(async()=>{current=false;manager.cancelExpired();await fs.rm(base,{recursive:true,force:true});});
    return {ctx,manager,accepted,request:(method,payload)=>manager.request(ctx,method,payload)};
}
test('native access filters membership, extent, unknown and metered connections, per-project consent',async t=>{
    assert.throws(()=>access('one','other'),/membership/);
    let calls=0;
    const {request,ctx,manager,accepted}=await setup(t,async()=>{calls++;return null;});
    assert.ok(accepted.allowed.size>0);
    assert.equal(await request('tile',{tile:[19,1,2]}),null);
    await assert.rejects(request('download',{tile:[19,1,2]}));
    await request('configure',{aerial:true,network:'unknown'});
    assert.match((await request('list')).status,/Paused/);
    await request('resume',{network:'metered'});
    assert.equal(calls,0);
    const other=await manager.request({...ctx,access:async()=>access('two')},'list');
    assert.equal(other.prefs.aerial,false);
    await request('configure',{paused:true,network:'unmetered'});
    assert.equal(calls,0);
});
test('revocation while fetching cancels publication of bytes and clears download consent',async t=>{
    let send, started;
    const ready=new Promise(resolve=>started=resolve);
    const {request,ctx}=await setup(t,async()=>({max:24,credit:'Example',tile:()=>new Promise(resolve=>{send=resolve;started();})}));
    await request('configure',{aerial:true,network:'unmetered'});
    await ready;
    const prior=ctx.access;
    ctx.access=async()=>access('one','other');
    await assert.rejects(request('list'),/membership/);
    send(Buffer.from('forbidden'));
    await new Promise(done=>setTimeout(done,25));
    ctx.access=prior;
    const data=await request('list');
    assert.equal(data.bytes,0);assert.equal(data.prefs.aerial,false);
});
test('native queue reuses completed authorised tiles across retry and clear',async t=>{
    let count=0;
    const {accepted,request}=await setup(t,async()=>({max:24,credit:'Example',tile:async()=>{count++;return Buffer.from('test');}}));
    async function wait(){
        for(let i=0;i<200;i++) {
            if((await request('list')).status.includes('checked')) return;
            await new Promise(resolve=>setTimeout(resolve,15));
        }
        assert.fail('refresh did not finish');
    }
    await request('configure',{aerial:true,network:'unmetered'});await wait();
    const tile=accepted.gardens[0].tiles.at(-1), first=count;
    assert.ok(first>0);assert.equal((await request('tile',{tile})).toString(),'test');
    await request('resume',{network:'unmetered'});await wait();assert.equal(count,first);
    await request('clear');assert.equal(await request('tile',{tile}),null);
});
