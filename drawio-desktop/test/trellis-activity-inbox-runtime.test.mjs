import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
/** Four native profiles test Activity only; accepted agreements/enrollments are disclosed fixtures. */
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { setup } from './helpers/csa-integration.mjs'; // NEW
import { createSyncthingService, writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { createCsaRuntime } from '../src/main/trellis-csa-runtime.js'; // NEW
import { createCsaService } from '../src/main/trellis-csa-service.js'; // NEW
import { createExchangeOrigin } from '../src/main/trellis-exchange-origin.js'; // NEW
import { createSeedChannelPolicy, verifySeedChannelPolicy } from '../src/main/trellis-exchange-channel-policy.js'; // NEW
import { createExchangeChannelOwner } from '../src/main/trellis-exchange-channel-owner.js'; // NEW
import { createExchangeChannelClient } from '../src/main/trellis-exchange-channel-client.js'; // NEW
import { announceActivityEndpoint, publishActivityViews, readActivityView } from '../src/main/trellis-exchange-activity-transport.js'; // NEW
import { createExchangeActivityIndex } from '../src/main/trellis-exchange-activity-index.js'; // NEW
import { createExchangeVault } from '../src/main/trellis-exchange-vault.js'; // NEW
import { createCoordinatorController } from '../src/main/trellis-coordinator-controller.js'; // NEW
import { canonical, digest, signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { cleanupRuntimeServices, runtimeOperation, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE

test('native mixed Activity synchronizes linked devices and fences revoked recipients across succession and departure', { skip: process.env.TRELLIS_SYNCTHING_RUNTIME_TEST !== '1', timeout: 360000 }, async t => { // NEW
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-activity-native-')), project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), peers={},services=[],runtimes=[],clients=[],addresses=new Map(); // NEW
 let seedOwner,seedTask,timer,complete=false,online=true,lastError,lastDiagnostics; // CHANGE
 t.after(()=>console.log('ACTIVITY_NATIVE_DIAGNOSTICS:',JSON.stringify({lastError,lastDiagnostics}))); // NEW
 t.after(async()=>{clearInterval(timer);for(const client of clients)client.cancel();await Promise.all(clients.map(client=>client.drain()));seedOwner?.cancel();await seedTask?.catch(()=>{});for(const runtime of runtimes)runtime.cancel();await Promise.all(runtimes.map(runtime=>runtime.drain()));await cleanupRuntimeServices(services,root,{retainProfile:!complete});}); // NEW
 for(const name of ['alice','bob','successor','bob2']){ // NEW
  let apiBase;const profile=path.join(root,name),daemon=createSyncthingService({fetch:(url,options)=>{apiBase=new URL(url).origin;return fetch(url,options);},profilePath:profile,userDataPath:profile,documentsPath:path.join(profile,'documents'),binaryRoot:path.join(project,'vendor/syncthing'),setStartup:async()=>{},onListening:({deviceId,port})=>addresses.set(deviceId,['tcp://127.0.0.1:'+port]),deviceAddresses:id=>addresses.get(id)||['dynamic']}); // CHANGE
  services.push(daemon);await daemon.start();const {deviceId}=await daemon.getTransportIdentity(),keys=JSON.parse(await fs.readFile(path.join(profile,'signing-key.json'),'utf8')); // CHANGE
  const api=async endpoint=>{const key=await fs.readFile(path.join(profile,'api-key'),'utf8'),response=await fetch(apiBase+'/rest/'+endpoint,{method:'POST',headers:{'X-API-Key':key}});await response.text();if(!response.ok)throw Error('Native metadata scan failed: '+response.status);}; // NEW
  peers[name]={deviceId,keys,daemon,api}; // NEW
 } // NEW
 /** Match the production transport's targeted scan hook; native replication still carries every file. */ // NEW
 const announce=(source,id,directory,filenames)=>Promise.allSettled(filenames.map(filename=>peers[source.peerName||source.identityId].api('db/scan?folder='+encodeURIComponent('trellis-exchange-'+id)+'&sub='+encodeURIComponent(path.relative(directory,filename).replaceAll('\\','/'))))); // NEW
 peers.alice.devices=[{deviceId:peers.successor.deviceId,publicKey:peers.successor.keys.publicKey}];peers.bob.devices=[{deviceId:peers.bob2.deviceId,publicKey:peers.bob2.keys.publicKey}]; // NEW
 const f=await setup(t,peers);f.alice.canvas.genesisCoordinatorPublicKey=f.alice.keys.publicKey; // NEW
 const consumerTransport=createCommunityTransport({profile:path.join(root,'bob2-crypto'),userDataPath:root,initialize:async()=>{},known:id=>id===f.bob.canvas.shareId?f.bob.canvas:null,collaborationStore:()=>f.bob.store,deviceId:()=>peers.bob2.deviceId,keys:()=>peers.bob2.keys,online:()=>true,writeAtomic,writeImmutable}); // NEW
 const bob2={...f.bob,peerName:'bob2',deviceId:peers.bob2.deviceId,keys:peers.bob2.keys,transport:consumerTransport}; // NEW
 let producer=f.alice; // NEW
 const consumers=[f.bob,bob2],endpoints=await Promise.all([f.alice.transport.endpoint(),f.bob.transport.endpoint(),bob2.transport.endpoint()]); // NEW
 const directory=async input=>({...await f.discovery(input),endpoints}); // CHANGE
 const current=async()=>({...await f.directory.read(),pending:false,online:true}); // NEW
 const csaRuntime=source=>{ // NEW
  const peer=peers[source.peerName||source.identityId]; // NEW
  return createCsaRuntime({profile:path.join(root,'csa-'+(source.peerName||source.identityId)),canvases:()=>source.identityId==='alice'?[source.canvas]:[],storeFor:()=>source.store,transport:{...source.transport,...f.communityTransport,publishCsa:async({advertisement})=>{const {state}=await f.directory.read(),evidence=(await source.store.exchangeAuthority()).evidence,record=await source.transport.sign({schema:3,kind:'exchange-listing',id:'activity-ad-'+digest(canonical([advertisement,state.heads])),communityId:f.entry.id,actorIdentityId:null,clock:state.clock+1,parents:state.heads,evidenceHashes:[digest(canonical(evidence))],data:advertisement});await f.directory.accept(record,[evidence]);return {listing:(await f.directory.read()).state.exchangeListings?.[advertisement.id]};}},writeAtomic,writeImmutable,configureChannel:input=>peer.daemon.configureMetadataChannel(input),announce:(id,directory,files)=>announce(source,id,directory,files),isOnline:()=>online&&peer.daemon.backgroundStatus().state==='syncing'}); // CHANGE
 }; // NEW
 for(const source of [f.alice,...consumers]){source.runtime=csaRuntime(source);runtimes.push(source.runtime);} // NEW
 function facade(source){ // NEW
  const identity={identityId:source.identityId,generation:1}, endpoint=endpoints.find(row=>row.payload.deviceId===source.deviceId); // NEW
  return createCsaService({identities:{requireSession:async()=>{},session:()=>identity,metadataRoot:()=>path.join(root,'identity-'+(source.peerName||source.identityId)),transport:async()=>({csa:source.runtime,backgroundStatus:()=>({state:'syncing'})}),communityArchive:(method,value,channel)=>method==='seal'?source.transport.seal(value,[endpoint],channel):source.transport.open(value,channel)},communities:{exchangeDirectory:directory}}); // NEW
 } // NEW
 await f.command('fixture-publication','csa.publish',f.data);await f.command('fixture-enrollment','csa.request',{id:'member',sizeId:'base',count:1,pickupId:'pickup-2026-06-01',offerRevision:1},'bob');await f.command('fixture-acceptance','csa.decide',{enrollmentId:'member',accept:true}); // NEW
 f.alice.runtime.start();const csa1=facade(f.bob);let csa2=facade(bob2); // NEW
 await waitForRuntime('Activity CSA contact',async()=>{const listing=(await directory()).listings.find(row=>row.id==='season');return !!listing?.csaRoute;}); // NEW
 const initial=await csa1.read({seasonId:'season',communityId:f.entry.id});assert.equal(initial.season.enrollments.length,1);const progress=initial.season.activityByEnrollment.member.bob; // CHANGE: retain the actual member view's cutoff instead of fetching it again later.
 assert.equal((await csa2.read({seasonId:'season',communityId:f.entry.id,method:'activity'})).rows.length,1); // NEW
 const agreement={id:'activity-seed',originAnchor:f.alice.anchor,originGarden:f.alice.garden,gardens:[f.alice,f.bob].map(source=>({anchor:source.anchor,garden:source.garden}))}; // NEW
 const E=globalThis.TrellisExchangeCore; // NEW
 const domain=E.apply(E.empty(),{id:'fixture-seed-proposal',kind:'trade.propose',at:Date.now(),data:{id:agreement.id,communityId:f.entry.id,parties:['alice','bob'],partyGardens:{alice:[f.alice.garden],bob:[f.bob.garden]},lines:[{from:f.alice.garden,to:f.bob.garden,cropRef:f.cropRef,seeds:1}]}},{identityId:'alice',member:true,can:()=>true}); // NEW
 let revoked=false; // NEW
 const authority=async anchor=>{const source=anchor.shareId===f.alice.anchor.shareId?producer:f.bob;const evidence=source===f.bob&&revoked?(await f.directory.read()).state.evidence.get(f.bob.anchor.shareId):(await source.store.exchangeAuthority()).evidence;return {evidence,position:projectAuthorityRecord(evidence.payload.coordination).payload.parent,coordinatorEndpoint:await source.transport.endpoint()};}; // NEW
 let policy,origin; // NEW
 const createSeed=()=>{ // NEW
  policy=createSeedChannelPolicy({agreement,transport:producer.transport,isOnline:()=>online,authority}); // NEW
  origin=createExchangeOrigin({canvas:producer.canvas,store:producer.store,transport:producer.transport,writeImmutable,gardenEvidence:async()=>(await producer.store.exchangeAuthority()).evidence,isOnline:()=>online,authorizeHistory:async scope=>['alice','bob'].includes(scope.identityId),authorizeChannel:async scope=>scope.identityId==='bob'&&[peers.bob2.deviceId,...revoked?[]:[peers.bob.deviceId]].includes(scope.deviceId)}); // NEW
 }; // NEW
  createSeed();await origin.initialize(agreement.id,f.alice.garden,domain,'fixture-seed-agreement',digest('fixture-seed-agreement')); // NEW
 const seedDirs=Object.fromEntries(Object.keys(peers).map(name=>[name,path.join(root,'seed-'+name)])); // NEW
 for(const [name,peer]of Object.entries(peers))await peer.daemon.configureMetadataChannel({kind:'exchange',id:'phase4-activity',directory:seedDirs[name],devices:Object.values(peers).map(row=>row.deviceId)}); // NEW
 /** Publish each exact role dependency through the selected native channel before its encrypted policy. */ // NEW
 async function readPolicy(nonce) { // NEW
  const selected=await policy.read(nonce),directory=seedDirs[producer.peerName||producer.identityId]; // NEW
  const repository=createProofRepository({directory:path.join(directory,'.trellis/proofs'),scope:{kind:'project',id:agreement.originAnchor.shareId},writeImmutable,onPublish:files=>announce(producer,'phase4-activity',directory,files),authorizeOrigin:async({ref})=>ref.scope.kind==='project'&&agreement.gardens.some(source=>source.anchor.shareId===ref.scope.id)}); // NEW
  for(const source of selected.payload.sources){const owner=source.anchor.shareId===producer.anchor.shareId?producer:f.bob;await repository.retain(source.evidence.payload.coordination.ref,owner.store.proofRepository);} // NEW
  return selected; // NEW
 } // NEW
 const ownerFor=()=>createExchangeChannelOwner({agreement,directory:seedDirs[producer.peerName||producer.identityId],deviceId:producer.deviceId,keys:producer.keys,profile:path.join(root,'seed-owner-'+producer.deviceId),origin,policy:readPolicy,transport:producer.transport,writeAtomic,writeImmutable,onPublish:files=>announce(producer,'phase4-activity',seedDirs[producer.peerName||producer.identityId],files),isOnline:()=>online,execute:async(snapshot,operation,actor)=>{assert.equal(operation.kind,'message');return {next:{...snapshot,state:E.apply(snapshot.state,operation,{identityId:actor.identityId,can:garden=>actor.gardens.some(row=>E.sameGarden(row,garden))})},result:{state:'accepted'}};}}); // CHANGE
 seedOwner=ownerFor(); // NEW
 let lastPublish=0;const tick=()=>{if(seedTask||!online)return seedTask;seedTask=(async()=>{lastDiagnostics=await seedOwner.process();if(Date.now()-lastPublish>=5000){lastPublish=Date.now();await publish();}})().catch(error=>{lastError=error.message;}).finally(()=>{seedTask=null;});return seedTask;};timer=setInterval(()=>void tick(),100);timer.unref(); // CHANGE
 const route=async()=>{const state=await producer.store.snapshot();return {agreementId:agreement.id,originAnchor:agreement.originAnchor,originGarden:agreement.originGarden,originPosition:{epoch:state.epoch,sequence:state.sequence,hash:state.headHash,deviceId:producer.deviceId},coordinatorEndpoint:await producer.transport.endpoint(),localGardens:[f.bob.garden]};}; // NEW
 async function clientFor(source){const client=createExchangeChannelClient({route:await route(),sourceAnchor:f.bob.anchor,directory:seedDirs[source.peerName||source.identityId],profile:path.join(root,'seed-client-'+source.deviceId),deviceId:source.deviceId,keys:source.keys,session:{identityId:'bob'},assertSession:()=>{},transport:source.transport,writeAtomic,writeImmutable,onPublish:files=>announce(source,'phase4-activity',seedDirs[source.peerName||source.identityId],files),isOnline:()=>online});clients.push(client);return client;} // CHANGE
 async function member(client,id,kind,data={}){await client.beginMember({id,kind,target:agreement.id,data},'delivery-'+id);let result;await waitForRuntime(id,async()=>{result=await client.memberResult('delivery-'+id);return result.state==='accepted';},60000);return result;} // CHANGE
 async function publish(){await publishActivityViews({directory:seedDirs[producer.peerName||producer.identityId],agreement,origin,readPolicy,transport:producer.transport,writeAtomic,publish:files=>announce(producer,'phase4-activity',seedDirs[producer.peerName||producer.identityId],files),isOnline:()=>online,now:Date.now});} // CHANGE
 for(const source of consumers)await announceActivityEndpoint(seedDirs[source.peerName||source.identityId],source.transport,writeAtomic,files=>announce(source,'phase4-activity',seedDirs[source.peerName||source.identityId],files)); // CHANGE
 await waitForRuntime('seed recipient endpoints',async()=>{const owner=seedDirs.alice;return(await fs.readdir(path.join(owner,'activity/endpoints')).catch(()=>[])).length===2;}); // NEW
 const seed1=await clientFor(f.bob),seed2=await clientFor(bob2); // NEW
 await publish();const firstRoute=await route(); // NEW
 const view=(source,previous,now=Date.now())=>readActivityView({directory:seedDirs[source.peerName||source.identityId],route:firstRoute,identityId:'bob',deviceId:source.deviceId,transport:source.transport,previous,now:()=>now}); // NEW
 await waitForRuntime('two linked native Activity views',async()=>!!await view(f.bob)&&!!await view(bob2)); // NEW
 const opened=await member(seed1,'open-seed','readAgreement');assert.ok(opened.activity.through);await member(seed1,'read-seed','ackActivity',{through:opened.activity.through});await publish(); // NEW
 await waitForRuntime('seed linked read progress',async()=>(await view(bob2))?.row.unread===0); // NEW
 await member(seed2,'unread-seed','ackActivity');await publish();await waitForRuntime('seed linked unread progress',async()=>(await view(f.bob))?.row.unread===1); // NEW
 assert.equal((await csa1.command({kind:'csa.read',target:'season',operationId:'read-csa',data:{enrollmentId:'member',through:progress.count,reminderVersion:progress.reminderVersion||0}})).state,'accepted'); // NEW
 assert.equal((await csa2.read({seasonId:'season',method:'activity'})).rows[0].unread,0); // NEW
 assert.equal((await csa2.command({kind:'csa.unread',target:'season',operationId:'unread-csa',data:{enrollmentId:'member'}})).state,'accepted'); // NEW
 assert.equal((await csa1.read({seasonId:'season',method:'activity'})).rows[0].unread,1); // NEW
 bob2.runtime.cancel();await bob2.runtime.drain();bob2.runtime=csaRuntime(bob2);runtimes.push(bob2.runtime);csa2=facade(bob2);const csaRows=(await csa2.read({seasonId:'season',method:'activity'})).rows;assert.equal(csaRows[0].unread,1); // CHANGE: reuse the just-verified restart rows when constructing the mixed index.
 const index=createExchangeActivityIndex();let summary; // CHANGE: capture the short-lived seed lease after the slower CSA channel read.
 await waitForRuntime('fresh mixed Activity summary',async()=>{summary=await view(f.bob);return summary?.expires>Date.now()+3000;}); // NEW
 index.replace({identityId:'bob',generation:1},new Map([[summary.row.id,{...summary,authorized:()=>true}],...csaRows.map(row=>[row.id,{row,expires:Date.now()+15000,authorized:()=>true}])]),true); // NEW
 assert.deepEqual(new Set(index.page({identityId:'bob',generation:1}).rows.map(row=>row.type)),new Set(['trade','enrollment'])); // NEW
 await peers.bob.daemon.setPaused({paused:true});online=false;assert.equal(await view(f.bob,summary,Date.now()+16000),null);online=true;await peers.bob.daemon.setPaused({paused:false}); // CHANGE: partition the native metadata channel while checking lease expiry.
 await waitForRuntime('Activity reconnect fresh summary',async()=>{const next=await view(f.bob);return next?.expires>summary.expires;}); // NEW
 const successor=peers.successor,replica=path.join(root,'successor-project'),replicaId='phase4-owner-replica'; // NEW
 await peers.alice.daemon.configureMetadataChannel({kind:'exchange',id:replicaId,directory:f.alice.canvas.folderPath,devices:[f.alice.deviceId,successor.deviceId]});await successor.daemon.configureMetadataChannel({kind:'exchange',id:replicaId,directory:replica,devices:[f.alice.deviceId,successor.deviceId]}); // NEW
 peers.alice.onPublish=files=>announce(f.alice,replicaId,f.alice.canvas.folderPath,files); // NEW
 const canvas={...structuredClone(f.alice.canvas),folderPath:replica,diagramPath:path.join(replica,'Garden.drawio')};let store; // NEW
 const transport=createCommunityTransport({profile:path.join(root,'successor-crypto'),userDataPath:root,initialize:async()=>{},known:id=>id===canvas.shareId?canvas:null,collaborationStore:()=>store,deviceId:()=>successor.deviceId,keys:()=>successor.keys,online:()=>true,writeAtomic,writeImmutable}); // NEW
 endpoints.push(await transport.endpoint()); // NEW
 const vault=createExchangeVault({canvas,transport,writeImmutable});store=createCollaborationStore({canvas,deviceId:successor.deviceId,keys:successor.keys,profile:path.join(root,'successor-store'),workspaceTransport:transport,writeAtomic,writeImmutable,onPublish:files=>announce({identityId:'successor'},replicaId,replica,files),beforeCoordinatorReady:state=>vault.assertReady(state)}); // NEW
 await origin.updateCoordinatorKeys('fixture-successor-wrap',digest('fixture-successor-wrap'),[endpoints[0],endpoints.at(-1)]); // NEW
 await waitForRuntime('Activity successor replica and wrapped keys',async()=>{await vault.assertReady(await store.snapshot());return true;}); // NEW
 clearInterval(timer);await seedTask?.catch(()=>{});seedOwner.cancel();f.alice.runtime.cancel();await f.alice.runtime.drain(); // NEW
 const before=createCoordinatorController({canvas:f.alice.canvas,deviceId:f.alice.deviceId,keys:f.alice.keys,store:f.alice.store,writeAtomic,writeImmutable,onPublish:files=>announce(f.alice,replicaId,f.alice.canvas.folderPath,files)}),after=createCoordinatorController({canvas,deviceId:successor.deviceId,keys:successor.keys,store,writeAtomic,writeImmutable,onPublish:files=>announce({identityId:'successor'},replicaId,replica,files)}); // NEW
 await before.requestHandoff(new Set([successor.deviceId]),successor.deviceId); // NEW
 await waitForRuntime('Activity acknowledged succession',async()=>{if(f.alice.canvas.coordinatorDeviceId===f.alice.deviceId&&before.status().draining!==true)await before.requestHandoff(new Set([successor.deviceId]),successor.deviceId);await Promise.allSettled([before.tick(new Set([successor.deviceId])),after.tick(new Set([f.alice.deviceId]))]);return canvas.coordinatorDeviceId===successor.deviceId&&f.alice.canvas.coordinatorDeviceId===successor.deviceId&&!before.status().draining;}); // NEW
 producer={...f.alice,peerName:'successor',deviceId:successor.deviceId,keys:successor.keys,canvas,store,transport};producer.runtime=csaRuntime(producer);runtimes.push(producer.runtime);producer.runtime.start();createSeed();seedOwner=ownerFor();timer=setInterval(()=>void tick(),100);timer.unref(); // NEW
 await waitForRuntime('Activity successor published contact',async()=>(await directory()).listings.find(row=>row.id==='season')?.csaRoute.endpoint.payload.deviceId===successor.deviceId); // NEW
 const nextClient=await clientFor(bob2),fresh=await member(nextClient,'after-handoff','readAgreement');assert.equal(fresh.agreement.id,agreement.id);await publish(); // NEW
 await waitForRuntime('seed summary signed by successor',async()=>!!await view(bob2,summary)); // NEW
 assert.equal((await runtimeOperation('CSA Activity after succession',()=>csa2.read({seasonId:'season',method:'activity'}))).rows.length,1); // CHANGE
 await f.directory.accept(f.communityRecord(f.bob,'detach',{diagramId:f.bob.canvas.diagramId},(await f.directory.read()).state)); // NEW
 assert.equal((await runtimeOperation('CSA Activity settlement after departure',()=>csa2.read({seasonId:'season',method:'activity'}))).rows.length,1); // CHANGE
 clearInterval(timer);await seedTask?.catch(()=>{}); // NEW: drain ordinary publication before the controlled revocation observation.
 const activeFile=path.join(seedDirs.successor,'activity/views',digest(f.bob.deviceId)+'.json'),priorBytes=await fs.readFile(activeFile); // CHANGE: capture the current publisher before revocation.
 const old=(await f.bob.store.exchangeAuthority()).evidence,removed=signRecord({...old.payload,revision:old.payload.revision+1,members:old.payload.members.map(person=>({...person,devices:person.devices.filter(device=>device.deviceId!==f.bob.deviceId)}))},f.bob.keys.privateKey); // CHANGE: revoke against current accepted authority, not a lagging directory position.
 const revoke=async()=>{const refresh=f.communityRecord(f.bob,'evidence-refresh',{},(await f.directory.read()).state);await f.directory.accept(signRecord({...refresh.payload,evidenceHashes:[digest(canonical(removed))]},f.bob.keys.privateKey),[removed]);revoked=true;}; // CHANGE
 await publishActivityViews({directory:seedDirs.successor,agreement,origin,readPolicy,transport:{...producer.transport,seal:async(value,recipients,channel)=>{const sealed=await producer.transport.seal(value,recipients,channel);if(!revoked&&recipients[0].payload.deviceId===f.bob.deviceId)await revoke();return sealed;}},writeAtomic,publish:files=>announce(producer,'phase4-activity',seedDirs.successor,files),isOnline:()=>online,now:Date.now}); // CHANGE: revoke after real encryption and before native publication.
 assert.equal(revoked,true);assert.equal(await fs.readFile(activeFile).then(bytes=>bytes.equals(priorBytes)),true); // CHANGE: revocation cannot produce a new recipient ciphertext.
 const denied=await runtimeOperation('revoked device receives no CSA Activity',()=>csa1.read({seasonId:'season',method:'activity'}));assert.equal(denied.rows,undefined); // CHANGE
 assert.equal((await runtimeOperation('approved linked device retains CSA Activity',()=>csa2.read({seasonId:'season',method:'activity'}))).rows.length,1); // CHANGE
 for(const peer of Object.values(peers))assert.deepEqual(await peer.daemon.listCanvases(),[]); // NEW
 t.diagnostic('ACTIVITY_FIXTURE: four independent native profiles; signed identities, linked devices, accepted seed proposal and CSA enrollment are setup fixtures. Activity uses production encrypted views, member channels, CSA facade/runtime, read cutoffs and acknowledged succession. Only the approved successor receives the producer replica. Last transient seed error: '+lastError); // NEW
 complete=true; // NEW
}); // NEW
