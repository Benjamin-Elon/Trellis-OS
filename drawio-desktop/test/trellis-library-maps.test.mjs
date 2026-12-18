import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLibraryMaps} from '../src/main/trellis-library-maps.js';
import {inspectDiagram} from '../src/main/trellis-share-protocol.js';

function state(id) {
    const users=JSON.stringify({usersEnabled:true,users:[{id:'owner',admin:true,portableIdentityId:'alice'}]});
    return inspectDiagram(`<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="${id}" trellis_users_json='${users}'><mxCell parent="0"/></object>
        <object id="garden" garden_module="1" trellis_geographic_anchor='{"v":1,"lng":1,"lat":2,"bearing":0}'><mxCell vertex="1" parent="1"><mxGeometry width="300" height="400" as="geometry"/></mxCell></object></root></mxGraphModel>`);
}
test('one idle queue prioritizes the visible library, stops on activity and rejects stale reads',async t=>{
    let owner={identityId:'alice',generation:1};
    const row=diagramId=>({diagramId,path:diagramId,source:'library',available:true,mapGardens:[{lat:2,lng:1}]});
    const rows=[row('other'),row('near'),row('open'),{...row('local'),source:'local'},
        {...row('pending'),available:false},{...row('left'),departing:true},{...row('pin'),mapGardens:undefined}];
    const library={list:async()=>({gardens:rows}),mapState:async item=>state(item.diagramId)};
    const started=Promise.withResolvers(),done=Promise.withResolvers(),order=[];
    let busy=0;
    const manager={cancelExpired(){},async warm(ctx,network,signal){
        const {projectId}=await ctx.access();
        assert.equal(++busy,1);
        order.push([projectId,ctx.priority.has('2/1')]);
        if(order.length===1) {
            started.resolve();
            await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
        }
        busy--;
        if(order.length===3) done.resolve();
    },async request(ctx){return (await ctx.access()).projectId;}};
    const maps=createLibraryMaps({manager,session:()=>owner,base:()=>'',library:()=>library,
        notify(){},track:fn=>fn(),opened:file=>file==='open',idleMs:10});
    const limit=setTimeout(()=>done.reject(Error('idle pass failed')),3000);
    t.after(()=>{clearTimeout(limit);owner=null;maps.reset();});
    maps.reset();
    maps.activity({visible:[{id:'pin',indexes:[0]},{id:'near',indexes:[0]}]});
    await started.promise;
    maps.activity();
    await done.promise;
    assert.deepEqual(order,[['near',true],['near',true],['other',false]]);
    for(const projectId of ['pin','left','local','pending']) assert.equal(await maps.read('footprint',{projectId}),null);
    assert.equal(await maps.read('footprint',{projectId:'near'}),'near');
    maps.observe([],owner);
    assert.equal(await maps.read('footprint',{projectId:'near'}),null);
    maps.observe(rows,owner);
    owner={identityId:'bob',generation:2};
    assert.equal(await maps.read('libraryTile',{projectId:'near',tile:[10,1,1]}),null);
});
