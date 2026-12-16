/** Four disposable identities exchange the actual signed project and directory records. */ // NEW
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { directoryRenderer } from './geographic-directory-render.mjs';
import { createMapManager, mapAccess } from '../../src/main/trellis-map-manager.js'; // NEW
import { inspectDiagram } from '../../src/main/trellis-share-protocol.js'; // NEW
import { randomUUID } from 'node:crypto';
import { testHomeCity } from './home-city.mjs';
import { createGardenCommunityService } from '../../src/main/trellis-garden-community-service.js';

const grantKey='trellis_geographic_publication', anchorKey='trellis_geographic_anchor';
const gardenCell=state=>state.cells.find(cell=>cell.id==='runtime-garden').node;
const listing=async peer=>(await peer.communities.list({scope:'map'})).communities;

export async function verifyGeographicPeers({owner,admin,reader,outside,eventually,t,refreshDirectories,directoryRefreshes}) {
    const render=directoryRenderer(t);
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
    const source = () => owner.daemon.communities.garden({shareId:project.entry.shareId,readOnly:true});
    const bootstrap = (await source()).bootstrap.payload.data.entry;
    async function converge(label,expected,coordinator=owner) {
        let previous,observedGroup;

        await eventually(label,async()=>{
            refreshDirectories([...new Set([coordinator,owner,reader])]);
            const group=(await listing(reader)).find(c=>c.id===communityId);
            observedGroup=group;
            const p=group?.gardens.find(g=>g.diagramId===diagramId);
            const observed=JSON.stringify({state:group?.mapStatus,joined:p?.joined,count:p?.mapPreviews.length});
            if(previous!==observed){previous=observed;console.log('Projection '+observed);}
            return p && !p.joined && JSON.stringify(p.mapPreviews)===JSON.stringify(expected) && group.mapStatus==='current';
        },120000,40000);
        await render(observedGroup,expected[0]); // NEW: validate pins, hierarchy, camera target and aggregate bounds.
        const proof=(await source()).proof;
        assert.ok(proof.signature);
        assert.deepEqual(proof.payload.mapPreviews||[],expected);
        const accepted=await eventually('complete accepted community evidence',async()=>{ // CHANGE
            const snapshot=await reader.daemon.communities.current({entry:bootstrap,operation:'snapshot'});
            return !snapshot.pending && snapshot;
        });
        assert.ok(!accepted.pending && accepted.state.members.has(reader.identityId));
        assert.deepEqual(accepted.state.evidence.get(project.entry.shareId).payload.mapPreviews||[],expected);
        assert.ok(!(await reader.daemon.listCanvases()).some(c=>c.shareId===project.entry.shareId));
        assert.ok(!(await listing(outside)).some(c=>c.gardens.length));
    }
    const move=(peer,garden,lng)=>peer.edit(garden,state=>gardenCell(state).setAttribute(anchorKey,JSON.stringify({v:1,lat:48.234,lng,bearing:27})));
    await move(owner,project,11.021);
    await converge('private project has no published location',[]);
    let generation=(await row(owner)).bindingGeneration;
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
    const superseded = (await source()).proof;
    await directoryRefreshes.get(reader)?.task;
    await reader.daemon.setPaused({paused:true});
    await publish(owner,project,null);
    await owner.communities.refresh(owner.identityId);
    async function restartOffline(expected) {
        reader.communities.close();
        await reader.daemon.stop();
        await reader.daemon.start();
        reader.communities=createGardenCommunityService({identities:reader.identities,library:reader.library});
        const offline=(await listing(reader)).find(c=>c.id===communityId);
        assert.equal(offline.mapStatus,'offline');
        await render(offline,expected[0],true);
        assert.deepEqual(offline.gardens.find(p=>p.diagramId===diagramId).mapPreviews,expected);
    }
    await restartOffline(exact);
    await reader.daemon.setPaused({paused:false});
    await converge('withdrawal replaces retained offline pin',[]);
    // Re-deliver a genuine older signature through the same evidence intake used by directory maintenance.
    await owner.daemon.communities.current({entry:bootstrap,operation:'evidence',proof:superseded});
    await owner.daemon.poll();
    const replay = await owner.daemon.communities.current({entry:bootstrap,operation:'snapshot'});
    assert.deepEqual(replay.state.evidence.get(project.entry.shareId).payload.mapPreviews||[],[]);
    assert.deepEqual((await row(reader)).mapPreviews,[]);
    await publish(owner,project,'approximate');
    await converge('republished approximate pin',[{lat:48.2,lng:11.9,visibility:'approximate'}]);
    await directoryRefreshes.get(reader)?.task;
    await reader.daemon.setPaused({paused:true});
    await owner.communities.detachGarden({communityId,diagramId});
    const approximate=[{lat:48.2,lng:11.9,visibility:'approximate'}];
    await restartOffline(approximate);
    await reader.daemon.setPaused({paused:false});
    await eventually('detach clears publication',async()=>{
        refreshDirectories([owner,reader]);
        return !(await row(reader));
    },120000,40000);
    await render((await listing(reader)).find(c=>c.id===communityId),null);
    await eventually('project acknowledges detachment',async()=>{
        refreshDirectories([owner]);
        return !(await source()).proof.payload.binding?.communityId;
    });
    await attach();
    await converge('rejoining needs fresh consent',[]);
    assert.notEqual((await row(owner)).bindingGeneration,generation);
    generation=(await row(owner)).bindingGeneration;
    await publish(owner,project,'exact');
    await converge('fresh owner grant after rejoining',exact);

    // NEW: prove the administrator actually sees the approved anchor before testing enforcement.
    const shareId=project.entry.shareId;
    const base=await eventually('administrator receives the exact grant',async()=>{
        await admin.daemon.poll();
        const response=await admin.daemon.collaborationAction('runtime',{shareId,kind:'history-state'});
        const cell=gardenCell(inspectDiagram(response.xml));
        return JSON.parse(cell.getAttribute(grantKey)||'null')?.generation===generation && response.xml;
    },120000,40000);
    admin.daemon.setContext(1,{diagramPath:other.path,diagramId,userId:other.entry.workerId});
    // NEW: the accepted XML can arrive before the authority record that permits a map read.
    const privateMap=await eventually('administrator has verified native map access',async()=>{
        const view=await admin.daemon.mapDocument(1,other.path);
        return JSON.parse(gardenCell(view.state).getAttribute(grantKey)||'null')?.generation===generation && view;
    },120000,40000);
    const access=mapAccess(privateMap.state,admin.identityId,true);
    const allowed=globalThis.TrellisSpatial.coverage(access.gardens);
    assert.ok(allowed.size>0);
    // NEW: use real native authorization and disk state with a synthetic provider. No external network.
    const baseDir=path.join(admin.identities.identityRoot(admin.identityId),'map-acceptance');
    const maps=createMapManager({aerial:async()=>({max:24,credit:'test',tile:async()=>Buffer.from('fixture')})});
    let cleared=false;
    admin.hooks.revoke=async id=>{
        assert.equal(id,diagramId);
        await maps.revoke(baseDir,admin.identityId,id);
        cleared=true;
    };
    const request=(method,payload)=>maps.request({base:baseDir,identity:admin.identityId,current:()=>true,
        access:async()=>mapAccess((await admin.daemon.mapDocument(1,other.path)).state,admin.identityId,true)
    },method,payload);
    await request('configure',{network:'unmetered',aerial:true,streets:false});
    await eventually('administrator caches authorised imagery',async()=>(await request('list')).status.includes('checked'));
    const tile=globalThis.TrellisSpatial.tiles(access.gardens[0],'aerial').at(-1);
    assert.ok(allowed.has(tile.join('/')));
    assert.equal((await request('tile',{tile})).toString(),'fixture');
    assert.equal(JSON.parse(gardenCell(privateMap.state).getAttribute(anchorKey)).lng,11.861);
    await assert.rejects(admin.edit(other,state=>gardenCell(state).setAttribute(anchorKey,
        JSON.stringify({v:1,lat:48.234,lng:12,bearing:27})),base),/owner|published|location|permission/i);
    // NEW: interrupt receipt delivery across a real signed coordinator change.
    async function handoff(from,to,replica) {
        const successor=(await to.daemon.getTransportIdentity()).deviceId;
        const result=await from.daemon.handoffCoordinators({deadline:Date.now()+60000});
        assert.ok(!result.projects?.some(p=>p.shareId===shareId),'Publication handoff did not complete');
        await eventually('publication successor accepts coordinator position',async()=>{
            await to.daemon.poll();
            return (await to.daemon.shareInfo({diagramPath:replica.path})).coordinatorDeviceId===successor;
        });
    }
    await directoryRefreshes.get(reader)?.task;
    await reader.daemon.setPaused({paused:true});
    await handoff(owner,admin,other);
    await admin.edit(other,state=>gardenCell(state).removeAttribute(grantKey),base);
    await eventually('successor signs withdrawal',async()=>{
        await admin.daemon.poll();
        const info=await admin.daemon.communities.garden({shareId});
        return info?.proof?.signature && !info.proof.payload.mapPreviews?.length;
    });
    await render((await listing(reader)).find(c=>c.id===communityId),exact[0],true);
    await reader.daemon.setPaused({paused:false});
    await converge('administrator withdrawal',[],admin);
    await handoff(admin,owner,project);

    // The removed device must learn the denial even after the project folder has closed.
    await directoryRefreshes.get(admin)?.task;
    await admin.daemon.setPaused({paused:true});
    owner.daemon.setContext('runtime',{diagramPath:project.path,diagramId,userId:project.entry.workerId});
    const accepted=await owner.daemon.collaborationAction('runtime',{shareId,kind:'history-state'});
    await owner.edit(project,state=>{
        const member=state.store.users.find(user=>user.id===other.entry.workerId);
        member.disabled=true;
    },accepted.xml);
    await owner.daemon.poll();
    await admin.daemon.setPaused({paused:false});
    await eventually('revoked administrator loses private maps',async()=>{
        await admin.daemon.poll();
        try {
            const view=await admin.daemon.mapDocument(1,other.path);
            mapAccess(view.state,admin.identityId,true);
            return false;
        } catch(error){return cleared && error.revoked===true && error.projectId===diagramId;}
    },120000,40000);
    assert.ok(!(await fs.readdir(baseDir,{recursive:true})).some(file=>/\.(png|pbf|json)$/.test(file)));
    for(const method of ['list','tile','resume']) await assert.rejects(request(method,{tile}),{revoked:true});
    assert.ok(!(await fs.readdir(baseDir,{recursive:true})).some(file=>/\.(png|pbf|json)$/.test(file)));
    await publish(owner,project,'approximate');
    await converge('remaining community member receives new preview',approximate);
    await directoryRefreshes.get(reader)?.task;
    await reader.daemon.setPaused({paused:true});
    await owner.communities.detachGarden({communityId,diagramId:entry.entry.diagramId});
    await restartOffline(approximate);
    await reader.daemon.setPaused({paused:false});
    await eventually('community departure clears directory access',async()=>{
        refreshDirectories([owner,reader]);
        const group=(await listing(reader)).find(c=>c.id===communityId);
        return group && !group.joined && !group.gardens.length;
    },120000,40000);
    await render((await listing(reader)).find(c=>c.id===communityId),null);
    t.diagnostic('Four-peer publication checks complete');
}
