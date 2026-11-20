/** Reconcile immutable Phase 5 cohorts and formal gates without repeating completed desktop campaigns. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import {fileURLToPath} from 'node:url'; // NEW
import {createRequire} from 'node:module'; // NEW
import {sources,changedInputs} from './verify-exchange-foundation.mjs'; // NEW
import {phase5Selection,coverageRows,coverageDependencies,auditReuse,command} from './verify-exchange-phase5.mjs'; // NEW
import {nativeFocusQualification,applyNativeFocusGate} from './phase5-native-focus.mjs'; // NEW
const project=fileURLToPath(new URL('../',import.meta.url)),root=path.join(project,'.test-artifacts/exchange-completion/phase5'),require=createRequire(import.meta.url); // NEW
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),read=async file=>JSON.parse(await fs.readFile(file,'utf8')),relative=file=>path.relative(project,file).replaceAll('\\','/'); // NEW
const cleanCounts=counts=>counts?.passed>0&&['failed','cancelled','skipped','todo'].every(key=>counts[key]===0); // NEW
/** Reviews are exact-source, behavior-specific decisions, never a blanket waiver of a failing check. */ // NEW
export function dependencyDecision({file,reportSha256,changes,current,reviews=[]}){ // NEW
 if(!changes.length)return {accepted:true,basis:'unchanged exercised dependencies'}; // NEW
 const review=reviews.find(row=>row.file===file&&row.reportSha256===reportSha256&&row.reason&&row.evidence?.length&&changes.every(name=>row.dependencies?.[name]===current[name])); // NEW
 return review?{accepted:true,basis:review.reason,evidence:review.evidence}:{accepted:false,basis:'Changed exercised dependencies require an exact-source scope review',changes}; // NEW
} // NEW
/** Re-read raw hashes and both source checkpoints before using any per-file pass from a failed cohort. */ // NEW
async function executions(){ // NEW
 const output=[];for(const entry of await fs.readdir(root,{withFileTypes:true})){if(!entry.isDirectory())continue;const directory=path.join(root,entry.name);let summary;try{summary=await read(path.join(directory,'summary.json'));}catch(error){if(error.code==='ENOENT')continue;throw error;} // NEW
  for(const result of summary.result?[summary.result]:summary.results||[]){if(summary.stage==='native-focus'||result.name==='electron-native-focus'||!result.files?.length||!result.hashes?.['report.json'])continue; // CHANGE: a foreground exception does not replace or inflate the hidden desktop ledger.
   const reportFile=path.join(result.directory,'report.json'),report=await read(reportFile);let valid=result.complete===true&&result.summaryPresent===true&&result.selection?.valid===true; // NEW
   for(const [name,expected] of Object.entries(result.hashes))if(sha(await fs.readFile(path.join(result.directory,name)))!==expected)throw new Error('Changed raw cohort evidence: '+result.directory+'/'+name); // NEW
   const beforeRaw=await read(path.join(directory,'source-before.json')),before=beforeRaw.sources||beforeRaw; // NEW
   let after;for(const filename of [summary.result?'source-after.json':'source-after-'+result.name+'.json','source-after.json']){try{const raw=await read(path.join(directory,filename));after=raw.sources||raw;break;}catch(error){if(error.code!=='ENOENT')throw error;}} // NEW
   valid=valid&&!!after&&changedInputs(before,after).length===0; // NEW
   for(const row of report.files){const file=path.basename(row.file.replaceAll('\\','/')),exact=result.selection?.workflow&&result.status==='passed';output.push({file,at:result.completedAt,counts:row.counts,startedAt:result.startedAt,scope:result.selection?.workflow||'all scenarios in selected file',passed:valid&&(exact||cleanCounts(row.counts)),stable:valid,report:relative(reportFile),reportSha256:result.hashes['report.json'],summary:relative(path.join(directory,'summary.json')),before,environment:result.command?.environment||{},cleanup:result.nativeCleanup||[]});} // CHANGE: an exact native selection never claims a full-file campaign pass.
  } // NEW
 }return output; // NEW
} // NEW
/** The established verifiers enforce raw samples, original latency limits, frozen inputs and complete workloads. */ // NEW
async function formalEvidence(kind,filename){ // NEW
 const checked=kind==='coordinator'?require('./check-coordinator-qualification.cjs').verifyQualification(project,filename):require('./check-collaboration-qualification.cjs').verifyPeerQualification(project,filename); // NEW
 const summary=await read(filename);return {kind,status:'passed',report:relative(filename),sha256:sha(await fs.readFile(filename)),checked,summary}; // NEW
} // NEW
/** Run real qualification serially only after source/harness repairs stabilize; never use pilot results. */ // NEW
export async function benchmarks(){ // NEW
 const directory=path.join(root,'formal-'+new Date().toISOString().replace(/[:.]/g,'-'));await fs.mkdir(directory,{recursive:true});const before=await sources(),results=[];await fs.writeFile(path.join(directory,'source-before.json'),JSON.stringify(before,null,2)); // NEW
 for(const [kind,script,marker]of [['coordinator','scripts/benchmark-coordinator-saves.cjs','Campaign:'],['peer','scripts/benchmark-peer-saves.cjs','Peer campaign:']]){ // NEW
  const execution=await command(kind,[script],directory,{TRELLIS_PHASE5_EXECUTION_CONTEXT:process.env.TRELLIS_PHASE5_EXECUTION_CONTEXT||'restricted-tool'});const log=await fs.readFile(execution.logfile,'utf8'),line=log.split(/\r?\n/).find(line=>line.startsWith(marker));let evidence; // NEW
  try{if(execution.status!=='passed'||!line)throw new Error('Formal command failed or omitted its report');let filename=line.slice(marker.length).trim();if(kind==='coordinator')filename=path.join(filename,'summary.json');evidence=await formalEvidence(kind,filename); // NEW
   const retained=path.join(directory,kind+'-raw');await fs.mkdir(retained);for(const run of evidence.summary.runs)for(const key of ['resultFile','logFile'])await fs.copyFile(run[key],path.join(retained,path.basename(run[key])));await fs.copyFile(filename,path.join(retained,'summary.json')); // NEW
  }catch(error){evidence={kind,status:'failed',error:error.message};}results.push({...evidence,execution});await fs.writeFile(path.join(directory,'summary.json'),JSON.stringify({status:'incomplete',results},null,2)); // NEW
  if(changedInputs(before,await sources()).length)break; // NEW
 }const after=await sources(),drift=changedInputs(before,after),summary={status:results.length===2&&results.every(row=>row.status==='passed')&&!drift.length?'passed':'failed',sourceStable:!drift.length,changedSources:drift,results,directory};await fs.writeFile(path.join(directory,'source-after.json'),JSON.stringify(after,null,2));await fs.writeFile(path.join(directory,'summary.json'),JSON.stringify(summary,null,2));console.log('PHASE5_FORMAL:',JSON.stringify(summary));return summary; // NEW
} // NEW
/** Build the current ledger from latest attempts; an older pass cannot hide a newer failure. */ // NEW
export async function reconcile(){ // NEW
 const current=await sources(),selection=phase5Selection(await fs.readdir(path.join(project,'test'))),runs=await executions(),reviews=await read(path.join(root,'dependency-reviews.json')).catch(error=>{if(error.code==='ENOENT')return [];throw error;}),ledger=[]; // NEW
 for(const [lane,files]of Object.entries(selection))for(const file of files){const latest=runs.filter(row=>row.file===file).sort((a,b)=>b.at.localeCompare(a.at))[0];if(!latest){ledger.push({file,lane,status:lane==='native'?'reuse-required':'unrun'});continue;}const dependencies=await coverageDependencies([file],current),changes=Object.keys(dependencies).filter(name=>dependencies[name]!==latest.before[name]),decision=dependencyDecision({file,reportSha256:latest.reportSha256,changes,current,reviews}); // NEW
  const {before,...evidence}=latest;ledger.push({file,lane,status:latest.passed&&decision.accepted?'passed':latest.passed?'review-required':'failed',...evidence,decision,dependencies}); // NEW
 } // NEW
 const formals=[];for(const entry of (await fs.readdir(root,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){if(!entry.isDirectory()||!entry.name.startsWith('formal-'))continue;const filename=path.join(root,entry.name,'summary.json');try{const summary=await read(filename);for(const row of summary.results||[]){if(!row.report){formals.push({kind:row.kind,status:'failed',error:row.error||'Incomplete formal report'});continue;}try{formals.push(await formalEvidence(row.kind,path.join(project,row.report)));}catch(error){formals.push({kind:row.kind,status:'failed',error:error.message});}}}catch(error){if(error.code!=='ENOENT')throw error;}} // NEW
 const latestFormal=kind=>formals.filter(row=>row.kind===kind).at(-1),rows=coverageRows(); // NEW
 for(const row of rows){let selected=(row.files||[]).map(file=>ledger.find(item=>item.file===file));if(row.desktop)selected=ledger.filter(item=>['node','electron'].includes(item.lane));if(row.command==='startup')selected=['trellis-first-open-electron.test.cjs','trellis-lifecycle-electron.test.cjs'].map(file=>ledger.find(item=>item.file===file)); // NEW
  const formal=row.benchmark&&latestFormal(row.benchmark);row.status=row.benchmark?(formal?.status||'unrun'):selected.length&&selected.every(item=>item?.status==='passed')?'passed':'gap';row.evidence=row.benchmark?(formal?[formal.report]:[]):selected.filter(Boolean).map(item=>({file:item.file,report:item.report,status:item.status}));row.remainingGap=row.status==='passed'?null:row.benchmark?formal?.error||'Complete unchanged-source formal qualification required':selected.filter(item=>item?.status!=='passed').map(item=>({file:item?.file,status:item?.status,changes:item?.decision?.changes})); // NEW
 } // NEW
 if(latestFormal('coordinator')?.status==='passed'&&latestFormal('peer')?.status==='passed'&&latestFormal('coordinator').checked.candidateHash!==latestFormal('peer').checked.candidateHash)for(const row of rows.filter(row=>row.benchmark)){row.status='gap';row.remainingGap='Coordinator and peer evidence must identify the same frozen candidate';} // NEW
 const native=ledger.find(row=>row.file==='trellis-activity-inbox-runtime.test.mjs'),wanted=runs.filter(row=>row.file==='trellis-garden-communities-runtime.test.mjs'&&row.cleanup?.some(item=>item.services?.length===3)).at(-1); // NEW
 const requiredNative=native?.status==='passed'&&native.cleanup.length>0&&native.cleanup.every(item=>item.services.length===4&&item.services.every(service=>service.ok===true&&service.forced===false))&&wanted?.passed&&ledger.find(row=>row.file==='trellis-garden-communities-runtime.test.mjs')?.status==='passed'; // NEW
 if(!requiredNative)rows.find(row=>row.id==='V01-authority').status='gap'; // NEW
 const cleanup=await read(path.join(root,'cleanup-audit.json')).catch(error=>{if(error.code==='ENOENT')return {status:'unrun'};throw error;}); // NEW
 if(cleanup.status!=='passed'||cleanup.liveOwnedDaemons!==0){rows.find(row=>row.id==='V03-startup').status='gap';rows.find(row=>row.id==='V03-startup').remainingGap='A complete owned-daemon cleanup audit is required';} // NEW
 for(const record of cleanup.records||[])if(sha(await fs.readFile(path.join(project,record.path)))!==record.sha256)throw new Error('Changed cleanup evidence: '+record.path); // NEW
 const nativeFocus=applyNativeFocusGate(rows,await nativeFocusQualification(project)); // NEW
 const status=nativeFocus.status!=='passed'?'blocked':rows.every(row=>row.status==='passed')?'passed':'incomplete',directory=path.join(root,'current');await fs.mkdir(directory,{recursive:true});const summary={phase:5,status,validationPassed:status==='passed',generatedAt:new Date().toISOString(),rows,ledger:ledger.map(({dependencies,...row})=>row),selection,nativeFocusQualification:nativeFocus,cleanupAudit:cleanup,nativeEvidence:{activity:native?.report,wanted:wanted?.report,requiredNative},reuse:await auditReuse(current),formalEvidence:formals.map(({summary,...row})=>row),limits:['Accumulated evidence; one initial desktop Node/Electron pass with focused affected reruns','Hidden regression plus one explicitly authorized visible Windows native-focus qualification','Actual Windows toast delivery/clicking excluded','Retained authority contexts are routing hints; accepted enrollments and current devices authorize delivery','Historical disk data remains retained','Revocation cannot erase already delivered copies','Permanent loss of an unreplicated final write retains the asynchronous-backup limitation','No Python, Android, installation, packaging or Phase 6 qualification'],phase6Validated:false}; // NEW
 for(const [name,value]of Object.entries({'summary.json':summary,'coverage.json':rows,'source-current.json':current,'ledger-with-dependencies.json':ledger}))await fs.writeFile(path.join(directory,name),JSON.stringify(value,null,2));await fs.writeFile(path.join(directory,'summary.md'),'# Phase 5 qualification\n\nStatus: **'+status+'**.\n\n'+rows.map(row=>'- '+row.id+': '+row.status+' — '+row.requirement).join('\n')+'\n\nHistorical failures and raw cohort reports remain unchanged.\n');console.log('PHASE5_RECONCILED:',status,directory);return summary; // NEW
} // NEW
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const mode=process.argv[2];if(!['benchmark','reconcile'].includes(mode))throw new Error('Use benchmark or reconcile');await (mode==='benchmark'?benchmarks():reconcile());} // NEW
