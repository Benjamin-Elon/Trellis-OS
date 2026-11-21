/** Native focus is a separate qualification; hidden Chromium passes cannot discharge it. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import {createRequire} from 'node:module'; // NEW
const require=createRequire(import.meta.url),sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'); // NEW
export const nativeFocusFile='garden-settings-focus-electron.test.cjs'; // NEW
export const nativeFocusEnvironment=Object.freeze({TRELLIS_PHASE5_HIDDEN:'0',TRELLIS_SETTINGS_FOCUS_FOREGROUND:'1',TRELLIS_SETTINGS_RECOVERY:'0',TRELLIS_SETTINGS_FOCUS_TRACE:'0'}); // NEW
const read=async file=>JSON.parse(await fs.readFile(file,'utf8')); // NEW
const focused=value=>value?.visible===true&&value.offscreen===false&&value.windowFocused===true&&value.webContentsFocused===true&&value.documentFocused===true; // NEW

/** Validate independent observations as well as runner provenance and unchanged source. */ // NEW
export function inspectNativeFocusProof({observation,result,cleanup,sourceStable,candidateMatches,hashesMatch}){ // NEW
 const block=reason=>({status:'blocked',reason}); // NEW
 if(!sourceStable||!candidateMatches)return block('Native-focus evidence does not cover the current unchanged candidate.'); // NEW
 if(!hashesMatch)return block('Native-focus raw evidence is missing or altered.'); // NEW
 if(result?.status!=='passed'||result.exitCode!==0||result.signal||result.complete!==true||result.summaryPresent!==true||result.selection?.valid!==true)return block('Native-focus execution was incomplete or failed.'); // NEW
 const env=result.command?.environment||{}; // NEW
 if(Object.entries(nativeFocusEnvironment).some(([key,value])=>env[key]!==value)||result.files?.length!==1||result.files[0]!==nativeFocusFile)return block('Native-focus evidence used an incompatible or hidden fixture mode.'); // NEW
 if(result.counts?.passed!==1||['failed','cancelled','skipped','todo'].some(key=>result.counts[key]!==0))return block('Native-focus selection did not complete exactly one passing scenario.'); // NEW
 if(observation?.kind!=='phase5-native-focus'||observation.platform!=='win32'||observation.complete!==true||observation.mode!=='foreground'||observation.focusEmulation!==false)return block('Actual Windows native focus has not been demonstrated.'); // NEW
 if(observation.cases?.length!==2||observation.cases.some((item,index)=>item.delayedCities!==(index===1)||item.keyboardPassed!==true||item.initial?.gardenNameFocused!==true||!focused(item.initial)||!focused(item.final)))return block('Both creation/loading cases must retain native focus and pass the keyboard sequence.'); // NEW
 if(cleanup?.allExitedNormally!==true||!cleanup.rows?.length||cleanup.rows.some(row=>row.normal!==true)||cleanup.code!==0)return block('Owned native-focus daemon shutdown was forced or unconfirmed.'); // NEW
 return {status:'passed',reason:'Both Windows native-focus cases passed against unchanged sources with normal owned-daemon exits.'}; // NEW
} // NEW

/** Read only the newest dedicated cohort; never fall back to an older pass after a later failure. */ // NEW
export async function nativeFocusQualification(project){ // NEW
 const root=path.join(project,'.test-artifacts/exchange-completion/phase5'); // NEW
 try{ // NEW
  const policy=await read(path.join(root,'qualification-constraints.json')); // NEW
  if(policy.nativeFocus?.requiredForPhase5Signoff!==true||policy.nativeFocus.visibleExceptionAuthorized!==true)return {status:'blocked',reason:'A native-focus pass and the explicit one-test foreground exception are required.'}; // NEW
  const names=(await fs.readdir(root,{withFileTypes:true})).filter(item=>item.isDirectory()&&item.name.startsWith('native-focus-')).map(item=>item.name).sort(); // NEW
  if(!names.length)return {status:'blocked',reason:'No dedicated native-focus qualification has been recorded.'}; // NEW
  const directory=path.join(root,names.at(-1)),cohort=await read(path.join(directory,'summary.json')); // NEW
  if(cohort.stage!=='native-focus')return {status:'blocked',reason:'The latest native-focus cohort has an invalid selection.'}; // NEW
  let hashesMatch=true;for(const name of ['events.ndjson','stderr.log','report.json','report.md','runtime-evidence.log'])if(sha(await fs.readFile(path.join(directory,'execution',name)))!==cohort.result?.hashes?.[name])hashesMatch=false; // CHANGE: every required raw artifact must be present and match its retained hash.
  const rawReport=await read(path.join(directory,'execution/report.json'));hashesMatch=hashesMatch&&rawReport.status==='passed'&&['passed','failed','cancelled','skipped','todo'].every(key=>rawReport.counts?.[key]===cohort.result?.counts?.[key]); // NEW
  const observationFile=path.join(directory,'fixture/native-focus.json'),cleanupFile=path.join(directory,'fixture/owned-daemons/daemon-tracker-exit.json'); // NEW
  const observationBytes=await fs.readFile(observationFile),cleanupBytes=await fs.readFile(cleanupFile); // NEW
  hashesMatch=hashesMatch&&cohort.nativeFocus?.observationSha256===sha(observationBytes)&&cohort.nativeFocus?.cleanupSha256===sha(cleanupBytes)&&!!cohort.result?.hashes?.['report.json']; // NEW
  let candidateMatches=false,candidateHash;try{candidateHash=require('./check-coordinator-qualification.cjs').verifyRuntime(project,path.join(directory,'sources'));candidateMatches=candidateHash===cohort.nativeFocus?.candidateHash;}catch(_){} // NEW
  const verdict=inspectNativeFocusProof({observation:JSON.parse(observationBytes),cleanup:JSON.parse(cleanupBytes),result:cohort.result,sourceStable:cohort.sourceStable===true&&cohort.status==='passed',candidateMatches,hashesMatch}); // NEW
  return {...verdict,evidence:path.relative(project,path.join(directory,'summary.json')).replaceAll('\\','/'),candidateHash}; // NEW
 }catch(error){return {status:'blocked',reason:'Native-focus qualification is unavailable: '+error.message};} // NEW
} // NEW

/** Both fresh campaigns and reconciliation apply the same mandatory blocker. */ // NEW
export function applyNativeFocusGate(rows,qualification){ // NEW
 const row=rows.find(item=>item.id==='V03-desktop');if(!row)throw new Error('Missing desktop qualification row'); // NEW
 row.nativeFocusQualification=qualification; // NEW
 if(qualification.status!=='passed'){row.status='blocked';row.remainingGap=qualification.reason;} // NEW
 return qualification; // NEW
} // NEW
