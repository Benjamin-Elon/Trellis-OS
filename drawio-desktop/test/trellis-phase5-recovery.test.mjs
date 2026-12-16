/** Real process crashes complement the existing deterministic accepted-write fault tests. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import {fileURLToPath} from 'node:url'; // NEW
import {spawn} from 'node:child_process'; // NEW
import {setup} from './helpers/csa-integration.mjs'; // NEW
import {createExchangeOrigin} from '../src/main/trellis-exchange-origin.js'; // NEW
import {tradeTermsDigest} from '../src/main/trellis-exchange-preparation.js'; // NEW
import {canonical,digest} from '../src/main/trellis-share-protocol.js'; // NEW
import {writeImmutable} from '../src/main/trellis-syncthing-service.js'; // NEW
import { proofInputReferences } from '../src/main/trellis-proof-input.js';
const WORKER_TIMEOUT_MS=30000,BOUNDARY_TIMEOUT_MS=3*WORKER_TIMEOUT_MS+10000; // CHANGE: independently bound the crash worker, retry and verification for every discovered boundary.
const worker=fileURLToPath(new URL('./helpers/phase5-crash-worker.mjs',import.meta.url)); // NEW
async function configuration(f,extra={}){ // NEW
 const sources=Object.fromEntries(Object.entries(f.gardens).map(([id,row])=>[id,{identityId:id,userId:row.userId,deviceId:row.deviceId,garden:row.garden,anchor:row.anchor,canvas:row.canvas,keys:{publicKey:row.keys.publicKey,privateKey:typeof row.keys.privateKey==='string'?row.keys.privateKey:row.keys.privateKey.export({type:'pkcs8',format:'pem'})}}])); // NEW
 const filename=path.join(f.root,'worker-config.json');await fs.writeFile(filename,JSON.stringify({root:f.root,sources,entry:f.entry,...extra}),{mode:0o600});return filename; // NEW
} // NEW
async function execute(t,f,config,input){ // NEW
 t.signal.throwIfAborted(); // CHANGE: cancellation forbids creating a new request against a retiring profile.
 const filename=path.join(f.root,'input-'+crypto.randomUUID()+'.json'),marker=filename+'.fault';await fs.writeFile(filename,JSON.stringify({...input,marker}),{mode:0o600}); // NEW
 const child=spawn(process.execPath,[worker,config,filename],{windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',data=>stdout+=data);child.stderr.on('data',data=>stderr+=data); // NEW
 const abort=()=>child.kill('SIGKILL');t.signal.addEventListener('abort',abort,{once:true});if(t.signal.aborted)abort();let timedOut=false;const timer=setTimeout(()=>{timedOut=true;abort();},WORKER_TIMEOUT_MS);const result=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));}).finally(()=>{clearTimeout(timer);t.signal.removeEventListener('abort',abort);});t.signal.throwIfAborted();assert.equal(timedOut,false,'Crash worker exceeded its operation deadline.'); // CHANGE: cancellation must stop the owned child and prevent later retries against a restored profile.
 if(input.fault){assert.ok(result.signal||result.code!==0);assert.ok(await fs.stat(marker).catch(()=>null),'Fault boundary not reached: '+stderr);const fault=JSON.parse(await fs.readFile(marker,'utf8'));assert.equal(fault.operationId,input.operationId);t.diagnostic((typeof input.fault==='string'?'EXPECTED_PROCESS_CRASH: ':'EXPECTED_WRITE_FAILURE: ')+JSON.stringify({...fault,...result}));return fault;} // CHANGE
 assert.equal(result.code,0,stderr||stdout);return JSON.parse(stdout.trim().split(/\r?\n/).at(-1)).result; // NEW
} // NEW
/** Restore only this test's owned temporary profile, then recover the original ID at each observed boundary. */ // NEW
async function sweep(t,f,config,input,verify){ // NEW
 for(const source of Object.values(f.gardens))await source.store.flush();const backup=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-phase5-baseline-'));t.after(()=>fs.rm(backup,{recursive:true,force:true}));await fs.cp(f.root,path.join(backup,'profile'),{recursive:true}); // NEW
 const restore=async()=>{assert.equal(path.dirname(f.root),path.resolve(os.tmpdir()));assert.ok(path.basename(f.root).startsWith('trellis-exchange-preparation-'));await fs.rm(f.root,{recursive:true,force:true});await fs.cp(path.join(backup,'profile'),f.root,{recursive:true});}; // NEW
 const baseline=await execute(t,f,config,{...input,trace:true});assert.ok(baseline.writes.length>0);t.diagnostic('DURABLE_BOUNDARIES: '+JSON.stringify({method:input.method,writes:baseline.writes})); // NEW
 for(let write=1;write<=baseline.writes.length;write++)for(const edge of ['before','after']){let recovered=false;await t.test(edge+' durable write '+write,{timeout:BOUNDARY_TIMEOUT_MS},async boundary=>{await restore();boundary.signal.throwIfAborted();await execute(boundary,f,config,{...input,fault:{write,edge}});await execute(boundary,f,config,input);await verify(boundary);recovered=true;});if(!recovered)throw Error('Recovery failed at '+edge+' durable write '+write);t.signal.throwIfAborted();}await restore(); // NEW
} // NEW

async function seedFixture(t){ // CHANGE: share only accepted setup between independent fault scenarios.
 const f=await setup(t),E=globalThis.TrellisExchangeCore;for(const source of Object.values(f.gardens))source.garden={...source.garden,pageId:source.garden.pageId||''};const line={from:f.alice.garden,to:f.bob.garden,cropRef:f.cropRef,varietyRef:'',seeds:20}; // NEW: production routes use normalized exact garden references.
 const agreement={id:'crash-trade',originAnchor:f.alice.anchor,originGarden:f.alice.garden,gardens:Object.values(f.gardens).map(row=>({anchor:row.anchor,garden:row.garden}))}; // NEW
 const domain=E.apply(E.empty(),{id:'fixture-proposal',kind:'trade.propose',at:1,data:{id:agreement.id,communityId:f.entry.id,parties:['alice','bob'],partyGardens:{alice:[f.alice.garden],bob:[f.bob.garden]},lines:[line]}},{identityId:'alice',member:true,can:()=>true}); // NEW
 const termsDigest=tradeTermsDigest(domain.trades[agreement.id]),communityProof=await f.directory.exportEvidence(); // NEW
 for(const source of Object.values(f.gardens)){const inventory={kind:'approve',garden:source.garden,actorIdentityId:source.identityId,agreementId:agreement.id,termsDigest,communityProof,originAnchor:f.alice.anchor,sources:[{anchor:f.alice.anchor,garden:f.alice.garden}],commitments:source===f.alice?[{lineId:'line-0',reservationId:'reserved-line',line}]:[]};await source.store.workspaceCommand('fixture',source.userId,{command:{kind:'inventory',inventory},baseRevision:null},'approve-'+source.identityId,[await source.transport.endpoint()]);} // NEW
 domain.trades[agreement.id].status='accepted';domain.trades[agreement.id].approvals=['alice','bob']; // NEW: disclosed accepted terms; production services own the effects under test.
 const origin=createExchangeOrigin({canvas:f.alice.canvas,store:f.alice.store,transport:f.alice.transport,writeImmutable,gardenEvidence:async()=>(await f.alice.store.exchangeAuthority()).evidence,isOnline:()=>true}); // NEW
 await origin.initialize(agreement.id,f.alice.garden,domain,'fixture-origin',digest('fixture-origin')); // NEW
 const permit={agreementId:agreement.id,garden:f.alice.garden,termsDigest,reservationId:'reserved-line',lineId:'line-0',intentId:'physical-intent',operationId:'physical-debit',lineDigest:digest(canonical(line))}; // NEW
 await origin.commit(agreement.id,'fixture-permit',digest('fixture-permit'),current=>({...current,accounting:{...current.accounting,handover:[permit]}})); // NEW
 const command={kind:'handover',garden:f.alice.garden,agreementId:agreement.id,termsDigest,reservationId:permit.reservationId,lineId:permit.lineId,intentId:permit.intentId,certificate:await origin.certificate('fixture-permit')},config=await configuration(f,{agreement}); // NEW
 const request={kind:'command',operationId:permit.operationId,termsDigest,command}; // NEW
 return {f,agreement,termsDigest,permit,config,request,line}; // NEW
} // NEW
async function receiveCommand(f,agreement,termsDigest,permit,certificate,line){
 // The receipt includes the earlier permit as well as current evidence. Stage the sender's
 // signed records before isolating the recipient, as the live Exchange transport does.
 const scope = { kind: 'project', id: f.alice.canvas.shareId };
 for (const ref of proofInputReferences(certificate)) {
     if (ref.kind === 'record' && ref.scope.kind === scope.kind && ref.scope.id === scope.id) {
         await f.bob.store.retainProof(ref, f.alice.store.proofRepository, [{ scope }]);
     }
 }
 return {kind:'receive',garden:f.bob.garden,actorIdentityId:'bob',reservationId:permit.reservationId,agreementId:agreement.id,termsDigest,source:{...certificate,line},lines:[{sourceIndex:0,cropRef:f.cropRef,varietyRef:'',seeds:20}]};
}
test('owner seed debit and receipt survive actual process crashes without a second physical stock effect',{timeout:120000},async t=>{ // CHANGE
 const {f,agreement,termsDigest,permit,config,request,line}=await seedFixture(t); // NEW
 await execute(t,f,config,{method:'source',request,operationId:permit.operationId,fault:'before-acceptance'}); // NEW
 assert.equal((await execute(t,f,config,{method:'stock'})).stock.items[0].seeds,100); // NEW
 await execute(t,f,config,{method:'source',request,operationId:permit.operationId,fault:'after-acceptance'}); // NEW
 assert.equal((await execute(t,f,config,{method:'stock'})).stock.items[0].seeds,80); // NEW
 const recovered=await execute(t,f,config,{method:'source',request:{kind:'lookup',operationId:permit.operationId,termsDigest}});assert.equal(recovered.state,'accepted'); // NEW
 const retried=await execute(t,f,config,{method:'source',request});assert.deepEqual(retried.certificate.receipt,recovered.certificate.receipt); // NEW
 const receipt=await receiveCommand(f,agreement,termsDigest,permit,recovered.certificate,line);
 await execute(t,f,config,{method:'receipt',identityId:'bob',command:receipt,operationId:'physical-receipt',fault:'after-acceptance'}); // NEW
 const before=await execute(t,f,config,{method:'stock',identityId:'bob'});assert.equal(before.stock.items[0].seeds,120); // NEW
 await execute(t,f,config,{method:'receipt',identityId:'bob',command:receipt,operationId:'physical-receipt'});const after=await execute(t,f,config,{method:'stock',identityId:'bob'});assert.equal(after.sequence,before.sequence);assert.equal(after.stock.items[0].seeds,120); // NEW
}); // NEW

async function collectionFixture(t){ // CHANGE
 const f=await setup(t);await f.command('publish','csa.publish',f.data);await f.command('request','csa.request',{id:'enrollment',sizeId:'base',count:1,pickupId:'pickup-2026-06-01',offerRevision:1},'bob');await f.command('accept','csa.decide',{enrollmentId:'enrollment',accept:true}); // NEW
 const data={enrollmentId:'enrollment',pickupId:'pickup-2026-06-01',confirm:true},now=Date.parse('2026-06-01T16:30:00Z'),config=await configuration(f,{now}); // NEW
 return {f,config,data}; // NEW
} // NEW
test('CSA confirmation survives actual process loss before reply and retains frozen quantities and its original evidence',{timeout:60000},async t=>{ // CHANGE
 const {f,config,data}=await collectionFixture(t); // NEW
 await execute(t,f,config,{method:'csa',operationId:'original-confirmation',data,fault:'after-acceptance'}); // NEW
 const before=await execute(t,f,config,{method:'csa-read'});assert.equal(before.season.pickups[0].frozen,true); // NEW
 await execute(t,f,config,{method:'csa',operationId:'original-confirmation',data});const after=await execute(t,f,config,{method:'csa-read'}); // NEW
 assert.deepEqual(after.season.allocations,before.season.allocations);assert.deepEqual(after.season.enrollments.enrollment.collections,before.season.enrollments.enrollment.collections);assert.deepEqual(after.season.enrollments.enrollment.quote,before.season.enrollments.enrollment.quote); // NEW
}); // NEW
test('seed source recovery covers before and after every durable writer boundary',async t=>{const {f,config,request,permit}=await seedFixture(t);await sweep(t,f,config,{method:'source',request,operationId:permit.operationId},async boundary=>assert.equal((await execute(boundary,f,config,{method:'stock'})).stock.items[0].seeds,80));}); // CHANGE: each durable boundary owns its worker/retry/verification deadline instead of sharing one expanding aggregate timeout.
test('seed receipt recovery covers before and after every durable writer boundary',async t=>{const {f,config,request,agreement,termsDigest,permit,line}=await seedFixture(t),accepted=await execute(t,f,config,{method:'source',request}),command=await receiveCommand(f,agreement,termsDigest,permit,accepted.certificate,line);await sweep(t,f,config,{method:'receipt',identityId:'bob',command,operationId:'physical-receipt'},async boundary=>assert.equal((await execute(boundary,f,config,{method:'stock',identityId:'bob'})).stock.items[0].seeds,120));}); // CHANGE: each durable boundary owns its worker/retry/verification deadline instead of sharing one expanding aggregate timeout.
test('CSA collection recovery covers before and after every durable writer boundary',async t=>{const {f,config,data}=await collectionFixture(t);await sweep(t,f,config,{method:'csa',operationId:'original-confirmation',data},async boundary=>assert.equal((await execute(boundary,f,config,{method:'csa-read'})).season.pickups[0].frozen,true));}); // CHANGE: each durable boundary owns its worker/retry/verification deadline instead of sharing one expanding aggregate timeout.
