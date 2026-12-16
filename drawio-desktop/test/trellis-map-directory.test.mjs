/** Exercise the persisted display projection independently of daemon timing. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapDirectoryEntry } from '../src/main/trellis-map-directory.js';

function fixture() {
    const disk=new Map(), entry={id:'community',genesisHash:'genesis'};
    const verification={
        async load(key){return structuredClone(disk.get(JSON.stringify(key)));},
        async save(key,value){disk.set(JSON.stringify(key),structuredClone(value));}
    };
    const state={online:true, sequence:1, generation:'one', visibility:'approximate', joined:true};
    const transport={communities:{proofRepositoryFor:async()=>({verification}),current:async()=>({online:state.online})}};
    const read=async()=>{
        if(state.pending) throw Object.assign(Error(),{code:'PROOF_PENDING'});
        const binding={communityId:entry.id,generation:state.generation};
        const point=state.visibility==='exact'?{lat:41.202,lng:2.345,visibility:'exact'}:{lat:41.2,lng:2.3,visibility:'approximate'};
        const payload={name:'Project',members:state.nonmember?[]:[{identityId:'alice',admin:true}],binding,mapPreviews:state.visibility?[point]:[]};
        return {community:{name:'Group'},members:new Set(state.joined?['alice']:[]),
            accessPosition:{source:'community:community',ancestors:state.ancestors,epoch:state.epoch||'a',sequence:state.sequence,hash:'v'+state.sequence},
            evidence:new Map([['share',{payload}]]), gardens:[{anchor:{shareId:'share',diagramId:'project'},description:'Orchard',bindingGeneration:state.live||state.generation}]};
    };
    return {state,load:(identityId='alice')=>mapDirectoryEntry({entry,identityId,transport,read,active(){},authorized:()=>!state.revoked,now:()=>123})};
}
test('offline restart uses only verified display fields and isolates identities',async()=>{
    const {state,load}=fixture();
    const live=await load();
    assert.equal(live.row.gardens[0].canAdminister,true);
    assert.equal(live.row.gardens[0].description,'Orchard');
    state.online=false;state.pending=true;
    const cached=await load();
    assert.equal(cached.status,'offline');assert.equal(cached.lastSync,123);
    assert.equal(cached.row.gardens[0].joined,false);
    assert.equal(cached.row.gardens[0].description,undefined);
    assert.equal(cached.row.gardens[0].canAdminister,false);
    assert.deepEqual(cached.row.gardens[0].mapPreviews,[{lat:41.2,lng:2.3,visibility:'approximate'}]);
    assert.equal((await load('bob')).row,undefined);
    state.online=true;
    assert.equal((await load()).status,'failed');
    state.pending=false;state.nonmember=true;state.sequence++;
    assert.equal((await load()).row.gardens[0].description,undefined);
});
test('withdrawal, older evidence, new binding and departure cannot restore exact pins',async()=>{
    const {state,load}=fixture();state.visibility='exact';
    assert.equal((await load()).row.gardens[0].mapPreviews[0].lng,2.345);
    state.sequence++;state.visibility=null;
    assert.deepEqual((await load()).row.gardens[0].mapPreviews,[]);
    state.sequence--;state.visibility='exact';
    assert.deepEqual((await load()).row.gardens,[]);
    state.sequence=3;state.live='two';
    assert.deepEqual((await load()).row.gardens,[]);
    state.sequence++;state.joined=false;
    assert.equal((await load()).status,'revoked');
    state.pending=true;
    assert.deepEqual((await load()).row.gardens,[]);
});

test('verified handoff rejects predecessor replay and confirmed device loss strips cached points',async()=>{ // NEW
    const {state,load}=fixture();
    await load();
    state.epoch='b'; state.sequence=2; state.ancestors=[{epoch:'a',sequence:1}]; state.visibility=null;
    assert.deepEqual((await load()).row.gardens[0].mapPreviews,[]);
    state.epoch='a'; state.sequence=10; state.visibility='exact';
    assert.deepEqual((await load()).row.gardens,[]);
    state.epoch='b'; state.sequence=3;
    assert.equal((await load()).row.gardens[0].mapPreviews.length,1);
    state.revoked=true;
    assert.equal((await load()).status,'revoked');
    state.pending=true;
    assert.deepEqual((await load()).row.gardens,[]);
});
