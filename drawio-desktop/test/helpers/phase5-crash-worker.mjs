/** A disposable process opens existing production stores; fixture keys never leave its temporary profile. */ // NEW
import fs from 'node:fs'; // NEW
import path from 'node:path'; // NEW
import {createCollaborationStore} from '../../src/main/trellis-collaboration-store.js'; // NEW
import {createCommunityTransport} from '../../src/main/trellis-community-transport.js'; // NEW
import {createExchangeSourceService} from '../../src/main/trellis-exchange-source-service.js'; // NEW
import {createCsaOwner} from '../../src/main/trellis-csa-owner.js'; // NEW
import {writeAtomic,writeImmutable} from '../../src/main/trellis-syncthing-service.js'; // NEW
const config=JSON.parse(fs.readFileSync(process.argv[2],'utf8')), input=JSON.parse(fs.readFileSync(process.argv[3],'utf8')); // NEW
let armed=false;const writes=[]; // CHANGE
/** Inject before and after every durable writer call, retaining the exact operation for recovery. */ // NEW
function writer(kind,write){return async(filename,...args)=>{if(!armed)return write(filename,...args);const number=writes.push({kind,path:path.relative(config.root,filename)});for(const edge of ['before','after']){if(edge==='after')await write(filename,...args);if(input.fault?.write===number&&input.fault.edge===edge){fs.writeFileSync(input.marker,JSON.stringify({phase:'durable-write-'+edge,operationId:input.operationId,number,...writes.at(-1)}));throw Object.assign(new Error('Injected durable write failure'),{code:'PHASE5_WRITE_FAULT'});}}};} // NEW
const atomic=writer('atomic',writeAtomic),immutable=writer('immutable',writeImmutable); // NEW
function crash(phase){ // NEW
 const marker=JSON.stringify({phase,operationId:input.operationId,pid:process.pid}); // NEW
 const fd=fs.openSync(input.marker,'w',0o600);try{fs.writeFileSync(fd,marker);fs.fsyncSync(fd);}finally{fs.closeSync(fd);} // NEW
 process.kill(process.pid,'SIGKILL'); // NEW: this exact worker is the explicitly selected fault target.
} // NEW
function sourceFor(identityId){ // NEW
 const saved=config.sources[identityId];let store; // NEW
 const transport=createCommunityTransport({profile:path.join(config.root,'crypto-'+identityId),userDataPath:config.root,initialize:async()=>{},deviceId:()=>saved.deviceId,keys:()=>saved.keys,writeAtomic:atomic,writeImmutable:immutable,online:()=>true,known:id=>id===saved.canvas.shareId?saved.canvas:null,collaborationStore:()=>store}); // CHANGE
 store=createCollaborationStore({canvas:saved.canvas,deviceId:saved.deviceId,keys:saved.keys,profile:path.join(config.root,'profile-'+identityId),workspaceTransport:transport,writeAtomic:atomic,writeImmutable:immutable,onTiming:event=>{if(armed&&input.fault==='after-acceptance'&&event.phase==='acceptance')crash('after-durable-acceptance');}}); // CHANGE
 return {...saved,store,transport}; // NEW
} // NEW
try{ // NEW
 const source=sourceFor(input.identityId||'alice');await source.store.snapshot(); // NEW
 if(input.fault==='before-acceptance')crash('before-acceptance');armed=true;let result; // NEW
 if(input.method==='stock'){result={stock:(await source.store.workspaceRead('worker',source.userId)).value.seeds,sequence:(await source.store.snapshot()).sequence};} // NEW
 else if(input.method==='source'){const service=createExchangeSourceService({agreement:config.agreement,garden:source.garden,canvas:source.canvas,store:source.store,transport:source.transport,writeImmutable:immutable,isOnline:()=>true});result=await service.operate(input.request);} // CHANGE
 else if(input.method==='receipt'){result=await source.store.workspaceCommand('worker',source.userId,{command:{kind:'inventory',inventory:input.command},baseRevision:null},input.operationId,[await source.transport.endpoint()]);} // NEW
 else{ // NEW
  const owner=createCsaOwner({canvas:source.canvas,store:source.store,transport:source.transport,writeImmutable:immutable,isOnline:()=>true,now:()=>config.now,authorize:async request=>({identityId:request.identityId,deviceId:request.endpoint.payload.deviceId,member:true,memberIdentities:['alice','bob'],entry:config.entry})}); // CHANGE
  const request={seasonId:'season',identityId:'alice',endpoint:await source.transport.endpoint(),communityId:config.entry.id}; // NEW
  result=input.method==='csa-read'?await owner.read({...request,method:'read'}):await owner.command({...request,operation:{id:input.operationId,kind:'csa.collect',data:input.data}}); // NEW
 } // NEW
 armed=false;await source.store.flush();console.log(JSON.stringify({result:input.trace?{result,writes}:result})); // CHANGE
}catch(error){console.error(JSON.stringify({message:error.message,code:error.code,stack:error.stack}));process.exitCode=1;} // NEW
