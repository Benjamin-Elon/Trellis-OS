/** Four disposable identities exchange the actual signed project and directory records. */ // NEW
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { testHomeCity } from './home-city.mjs';
import { createGardenCommunityService } from '../../src/main/trellis-garden-community-service.js';

const grantKey='trellis_geographic_publication', anchorKey='trellis_geographic_anchor';
const gardenCell=state=>state.cells.find(cell=>cell.id==='runtime-garden').node;
const listing=async peer=>(await peer.communities.list({scope:'map'})).communities;

export async function verifyGeographicPeers({owner,admin,reader,outside,eventually,t}) {
    const entry=await owner.garden('Membership'), project=await owner.garden('Publication');
    const {diagramId}=project.entry;
    async function join(garden,peer,name,isAdmin) {
        const userId=randomUUID(),{shareId,diagramId}=garden.entry;
        await owner.edit(garden,state=>{
            state.store.users.push({id:userId,name,email:name+'@example.org',portableIdentityId:peer.identityId,admin:isAdmin,disabled:false});
            gardenCell(state).setAttribute('trellis_access_user_ids_json',JSON.stringify([userId]));
        });
        const invitation=await owner.daemon.createDeviceInvite('runtime',{shareId,userId});
        const joined=await peer.daemon.joinCanvas({block:invitation.block});
        await owner.daemon.requestMembership('runtime',{shareId,operation:'approve',reply:joined.reply});
        await eventually(name+' receives project',async()=>{
            await peer.daemon.poll();
            return (await peer.daemon.listCanvases()).some(c=>c.shareId===shareId&&c.available&&!c.pending);
        },120000,40000);
        await eventually(name+' imports verified project',async()=>{
            try{return (await peer.library.importCurrent({path:joined.diagramPath,diagramId,userId})).ok;}
            catch(e){if(['ENOENT','PEER_DEPENDENCY_PENDING'].includes(e.code))return false;throw e;}
        },120000,40000);
        return {path:joined.diagramPath,entry:{shareId,diagramId,workerId:userId}};
    }
    await join(entry,reader,'Carol',false);
    const other=await join(project,admin,'Bob',true);
    const {communityId}=await owner.communities.create({diagramId:entry.entry.diagramId,name:'Map test',
        homeLocation:{kind:'city',cityId:testHomeCity.cityId,name:testHomeCity.name,region:testHomeCity.region,country:testHomeCity.country}});
    const attach=()=>owner.communities.addGarden({communityId,diagramId});
    await attach();
    const row=async peer=>(await listing(peer)).find(c=>c.id===communityId)?.gardens.find(p=>p.diagramId===diagramId);
    async function converge(label,expected) {
        await eventually(label,async()=>{
            for(const peer of [owner,reader]) await peer.communities.refresh(peer.identityId);
            const p=await row(reader);
            return p && !p.joined && JSON.stringify(p.mapPreviews)===JSON.stringify(expected);
        },120000,40000);
        assert.ok(!(await listing(outside)).some(c=>c.gardens.length));
    }
    const move=(peer,garden,lng)=>peer.edit(garden,state=>gardenCell(state).setAttribute(anchorKey,JSON.stringify({v:1,lat:48.234,lng,bearing:27})));
    await move(owner,project,11.021);
    await converge('private project has no published location',[]);
    const generation=(await row(owner)).bindingGeneration;
    assert.ok(generation!=null);
    const publish=(peer,garden,visibility)=>peer.edit(garden,state=>{
        const cell=gardenCell(state);
        if(!visibility)cell.removeAttribute(grantKey);
        else cell.setAttribute(grantKey,JSON.stringify({v:1,owner:project.entry.workerId,communityId,generation,visibility}));
    });
    await assert.rejects(publish(admin,other,'exact'),/owner|publish|location|permission/i);
    await publish(owner,project,'approximate');
    await converge('reader receives rounded publication',[{lat:48.2,lng:11,visibility:'approximate'}]);
    await move(owner,project,11.861);
    await converge('approved move preserves precision',[{lat:48.2,lng:11.9,visibility:'approximate'}]);
    await publish(owner,project,'exact');
    const exact=[{lat:48.234,lng:11.861,visibility:'exact'}];
    await converge('reader receives exact consent',exact);
    await reader.daemon.setPaused({paused:true});
    await publish(owner,project,null);
    await owner.communities.refresh(owner.identityId);
    reader.communities=createGardenCommunityService({identities:reader.identities,library:reader.library});
    const offline=(await listing(reader)).find(c=>c.id===communityId);
    assert.equal(offline.mapStatus,'offline');
    assert.deepEqual(offline.gardens.find(p=>p.diagramId===diagramId).mapPreviews,exact);
    await reader.daemon.setPaused({paused:false});
    await converge('withdrawal replaces retained offline pin',[]);
    await publish(owner,project,'approximate');
    await converge('republished approximate pin',[{lat:48.2,lng:11.9,visibility:'approximate'}]);
    await owner.communities.detachGarden({communityId,diagramId});
    await eventually('detach clears publication',async()=>{
        await owner.communities.refresh(owner.identityId);await reader.communities.refresh(reader.identityId);
        return !(await row(reader));
    },120000,40000);
    await attach();
    await converge('rejoining needs fresh consent',[]);
    assert.notEqual((await row(owner)).bindingGeneration,generation);
    t.diagnostic('Four-peer publication checks complete');
}
