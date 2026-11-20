/** Resume Phase 5 after narrow repairs without repeating the completed desktop Node pass. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import {fileURLToPath} from 'node:url'; // NEW
import {createRequire} from 'node:module'; // NEW
import crypto from 'node:crypto'; // NEW
import {sources,changedInputs,runLane,nativeWorkflows} from './verify-exchange-foundation.mjs'; // NEW
import {phase5Selection,coverageDependencies} from './verify-exchange-phase5.mjs'; // NEW
import {nativeFocusFile,nativeFocusEnvironment} from './phase5-native-focus.mjs'; // NEW
const require=createRequire(import.meta.url),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'); // NEW
const project=fileURLToPath(new URL('../',import.meta.url)); // NEW
const read=async name=>JSON.parse(await fs.readFile(path.resolve(project,name),'utf8')); // NEW
/** Literal imports plus named dynamic fixture loads conservatively invalidate affected files. */ // NEW
export async function repairSelection(baseline,current){ // NEW
 const checkpoint=await read(path.join(baseline,'source-after-node.json')),prior=checkpoint.sources||checkpoint,report=await read(path.join(baseline,'node/report.json')); // NEW
 const changed=changedInputs(prior,current),selection=phase5Selection(await fs.readdir(path.join(project,'test'))),rows=[]; // NEW
 for(const file of selection.node){ // NEW
  const dependencies=await coverageDependencies([file],current),texts=await Promise.all(Object.keys(dependencies).map(name=>fs.readFile(path.join(project,name),'utf8'))); // NEW
  const changedDependencies=changed.filter(name=>dependencies[name]||texts.some(text=>text.includes(name)||text.includes(path.posix.basename(name)))); // NEW
  const previous=report.files.find(row=>row.file.replaceAll('\\','/').endsWith('/'+file)),passed=previous&&previous.counts.passed>0&&!['failed','cancelled','skipped','todo'].some(key=>previous.counts[key]); // NEW
  rows.push({file,decision:passed&&!changedDependencies.length?'reuse':'rerun',changedDependencies,priorCounts:previous?.counts||null,dependencies}); // NEW
 } // NEW
 return {baseline,changedSources:changed,rows,files:rows.filter(row=>row.decision==='rerun').map(row=>row.file)}; // NEW
} // NEW
/** A cohort is immutable evidence: source drift invalidates it, and failures remain recorded. */ // NEW
export async function runPhase5Cohort(stage,baseline,files){ // CHANGE
 const directory=path.join(project,'.test-artifacts/exchange-completion/phase5',stage+'-'+new Date().toISOString().replace(/[:.]/g,'-'));await fs.mkdir(directory,{recursive:true}); // NEW
 const before=await sources(),selection=phase5Selection(await fs.readdir(path.join(project,'test'))); // NEW
 await fs.writeFile(path.join(directory,'source-before.json'),JSON.stringify(before,null,2));let lane,plan,candidateHash; // CHANGE
 if(stage==='node-repairs'){plan=await repairSelection(baseline,before);lane={name:'node',files:plan.files,environment:{TRELLIS_DIALOG_BENCHMARK:'1'}};await fs.writeFile(path.join(directory,'reuse-decisions.json'),JSON.stringify(plan,null,2));} // NEW
 else if(stage==='targeted-node'){if(!files?.length||files.some(file=>!selection.node.includes(file)))throw new Error('Select existing desktop Node files');lane={name:'node',files,environment:{TRELLIS_DIALOG_BENCHMARK:'1'}};} // NEW
 else if(stage==='electron'||stage==='targeted-electron'){if(stage==='targeted-electron'&&(!files?.length||files.some(file=>!selection.electron.includes(file))))throw new Error('Select existing desktop Electron files');lane={name:'electron',files:stage==='electron'?selection.electron:files,environment:{TRELLIS_PHASE5_HIDDEN:'1',TRELLIS_GARDEN_JOIN_ELECTRON_TEST:'1',TRELLIS_IDENTITY_LOGIN_ELECTRON_TEST:'1',TRELLIS_SETTINGS_FOCUS_FOREGROUND:'0'}};} // CHANGE
 else if(stage==='native-focus'){ // NEW
  const policy=await read('.test-artifacts/exchange-completion/phase5/qualification-constraints.json');if(policy.nativeFocus?.visibleExceptionAuthorized!==true)throw new Error('The focused visible native-focus exception must be authorized.'); // NEW
  const sourceRoot=require('../test/helpers/responsiveness-sources.cjs').captureSources(project,path.join(directory,'sources'));candidateHash=require('./check-coordinator-qualification.cjs').verifyRuntime(project,sourceRoot); // NEW
  lane={name:'electron-native-focus',files:[nativeFocusFile],environment:{...nativeFocusEnvironment,TRELLIS_NATIVE_FOCUS_OUTPUT:path.join(directory,'fixture')}}; // NEW
 } // NEW
 else if(stage==='stress')lane={name:'stress',files:selection.stress,environment:{TRELLIS_SAVE_STRESS_TEST:'1'}}; // NEW
 else if(stage==='native-activity')lane={name:'native',files:['trellis-activity-inbox-runtime.test.mjs']}; // NEW
 else if(stage==='native-wanted')lane={name:'native',files:['trellis-garden-communities-runtime.test.mjs'],workflow:nativeWorkflows.wanted}; // NEW
 else throw new Error('Unknown Phase 5 cohort: '+stage); // NEW
 lane.environment={...lane.environment,TRELLIS_PHASE5_EXECUTION_CONTEXT:process.env.TRELLIS_PHASE5_EXECUTION_CONTEXT||'restricted-tool'}; // NEW: record native execution permission separately from Chromium's retained security settings.
 console.log('PHASE5_COHORT:',stage,directory,JSON.stringify(lane.files)); // NEW
 const result=await runLane({...lane,concurrency:1},path.join(directory,'execution')),after=await sources(),drift=changedInputs(before,after); // NEW
 await fs.writeFile(path.join(directory,'source-after.json'),JSON.stringify(after,null,2)); // NEW
 const summary={stage,status:drift.length?'invalidated':result.status,sourceStable:!drift.length,changedSources:drift,baseline:baseline||null,directory,result,plan:plan?{files:plan.files,reused:plan.rows.filter(row=>row.decision==='reuse').map(row=>row.file)}:null}; // NEW
 if(stage==='native-focus'){ // NEW
  summary.nativeFocus={candidateHash};for(const [key,name]of [['observationSha256','native-focus.json'],['cleanupSha256','owned-daemons/daemon-tracker-exit.json']]){try{summary.nativeFocus[key]=hash(await fs.readFile(path.join(directory,'fixture',name)));}catch(error){summary.nativeFocus.error=error.message;summary.status='failed';}} // NEW
  try{if(require('./check-coordinator-qualification.cjs').verifyRuntime(project,path.join(directory,'sources'))!==candidateHash)throw new Error('Native-focus candidate changed');}catch(error){summary.status='invalidated';summary.nativeFocus.error=error.message;} // NEW
 } // NEW
 await fs.writeFile(path.join(directory,'summary.json'),JSON.stringify(summary,null,2));console.log('PHASE5_COHORT_RESULT:',JSON.stringify(summary));return summary; // NEW
} // NEW
