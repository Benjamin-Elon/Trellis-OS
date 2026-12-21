/** Fail closed on ambiguous phase selection and missing desktop inventory entries. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import {phase5Selection,coverageRows} from '../scripts/verify-exchange-phase5.mjs'; // NEW
import {parseVerificationArgs,developmentLanes} from '../scripts/verify-exchange-foundation.mjs'; // NEW
import {dependencyDecision} from '../scripts/verify-exchange-phase5-evidence.mjs'; // NEW
import {inspectNativeFocusProof,applyNativeFocusGate,nativeFocusEnvironment,nativeFocusQualification,nativeFocusFile} from '../scripts/phase5-native-focus.mjs'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import {createRequire} from 'node:module'; // NEW
const require=createRequire(import.meta.url); // NEW
test('Phase 5 is exclusive and preserves every desktop suite in an explicit lane',async()=>{ // NEW
 assert.equal(parseVerificationArgs(['--phase5']).phase5,true);for(const args of [['--phase5','--phase2'],['--phase5','--phase3'],['--phase5','--dev','--group','csa'],['--phase5','--file','anything.test.mjs']])assert.throws(()=>parseVerificationArgs(args)); // NEW
 const names=await fs.readdir(new URL('./',import.meta.url)),selected=phase5Selection(names),all=Object.values(selected).flat();assert.equal(all.length,new Set(all).size);assert.deepEqual([...all].sort(),names.filter(name=>/\.test\.[cm]js$/.test(name)).sort());assert.ok(selected.native.includes('trellis-activity-inbox-runtime.test.mjs'));assert.deepEqual(selected.stress,['trellis-save-stress.test.mjs']); // NEW
 for(const file of ['trellis-phase5-recovery.test.mjs','trellis-phase5-privacy.test.mjs','trellis-phase5-storage.test.mjs','trellis-phase5-verification.test.mjs'])assert.equal(developmentLanes({file},names)[0].files[0],file); // NEW
 for(const row of coverageRows())for(const file of row.files||[])assert.ok(all.includes(file),row.id+': '+file); // NEW
}); // NEW

/** Synthetic proof fixtures test the gate; they are never physical native-focus evidence. */ // NEW
function nativeProof(){ // NEW
 const focus={visible:true,offscreen:false,windowFocused:true,webContentsFocused:true,documentFocused:true,gardenNameFocused:true}; // NEW
 return {sourceStable:true,candidateMatches:true,hashesMatch:true,result:{status:'passed',exitCode:0,signal:null,complete:true,summaryPresent:true,selection:{valid:true},files:[nativeFocusFile],counts:{passed:1,failed:0,cancelled:0,skipped:0,todo:0},command:{environment:{...nativeFocusEnvironment}}},observation:{kind:'phase5-native-focus',platform:'win32',complete:true,mode:'foreground',focusEmulation:false,cases:[false,true].map(delayedCities=>({delayedCities,initial:{...focus},final:{...focus},keyboardPassed:true}))},cleanup:{code:0,allExitedNormally:true,rows:[{normal:true}]}}; // NEW
} // NEW
for(const [label,mutate]of [ // NEW
 ['source drift',p=>{p.sourceStable=false;}],['stale candidate',p=>{p.candidateMatches=false;}],['altered raw report',p=>{p.hashesMatch=false;}], // NEW
 ['failed execution',p=>{p.result.status='failed';}],['nonzero exit',p=>{p.result.exitCode=1;}],['missing summary',p=>{p.result.summaryPresent=false;}],['invalid selection',p=>{p.result.selection.valid=false;}],['skipped case',p=>{p.result.counts.skipped=1;}], // NEW
 ['hidden mode',p=>{p.result.command.environment.TRELLIS_PHASE5_HIDDEN='1';}],['recovery shortcut',p=>{p.result.command.environment.TRELLIS_SETTINGS_RECOVERY='1';}],['incomplete observations',p=>{p.observation.complete=false;}],['non-Windows host',p=>{p.observation.platform='linux';}],['emulated focus',p=>{p.observation.focusEmulation=true;}], // NEW
 ['hidden native window',p=>{p.observation.cases[0].initial.visible=false;}],['offscreen rendering',p=>{p.observation.cases[0].initial.offscreen=true;}],['missing OS focus',p=>{p.observation.cases[0].initial.windowFocused=false;}],['missing WebContents focus',p=>{p.observation.cases[0].initial.webContentsFocused=false;}],['wrong initial control',p=>{p.observation.cases[0].initial.gardenNameFocused=false;}],['focus lost after input',p=>{p.observation.cases[1].final.documentFocused=false;}],['incomplete keyboard checks',p=>{p.observation.cases[1].keyboardPassed=false;}],['missing delayed case',p=>{p.observation.cases.pop();}], // NEW
 ['forced cleanup',p=>{p.cleanup.rows[0].normal=false;}],['unconfirmed cleanup',p=>{p.cleanup.allExitedNormally=false;}],['missing owned exits',p=>{p.cleanup.rows=[];}] // NEW
])test('native-focus sign-off rejects '+label,()=>{const proof=nativeProof();mutate(proof);const verdict=inspectNativeFocusProof(proof),rows=[{id:'V03-desktop',status:'passed'}];applyNativeFocusGate(rows,verdict);assert.equal(verdict.status,'blocked');assert.equal(rows[0].status,'blocked');}); // NEW

test('a native-focus pass does not waive other desktop failures',()=>{const rows=[{id:'V03-desktop',status:'gap'}];const verdict=inspectNativeFocusProof(nativeProof());assert.equal(verdict.status,'passed');applyNativeFocusGate(rows,verdict);assert.equal(rows[0].status,'gap');}); // NEW

test('native-focus reader verifies immutable files and current sources without falling back to an earlier pass',async t=>{ // NEW
 const project=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-native-focus-proof-')),root=path.join(project,'.test-artifacts/exchange-completion/phase5'),directory=path.join(root,'native-focus-2026-11-20T00-00-00-000Z'),proof=nativeProof(),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'); // NEW
 t.after(async()=>{assert.equal(path.dirname(project),path.resolve(os.tmpdir()));await fs.rm(project,{recursive:true,force:true});}); // NEW
 for(const name of ['src/main','drawio/src/main/webapp/js','drawio/src/main/webapp/plugins/garden_planner_plugins','drawio/src/main/webapp/mxgraph','test/helpers','scripts',path.relative(project,directory)+'/execution',path.relative(project,directory)+'/fixture/owned-daemons'])await fs.mkdir(path.join(project,name),{recursive:true}); // NEW
 for(const name of ['package.json','package-lock.json','drawio/src/main/webapp/index.html','drawio/src/main/webapp/mxgraph/mxClient.js'])await fs.writeFile(path.join(project,name),'fixture'); // NEW
 await fs.writeFile(path.join(root,'qualification-constraints.json'),JSON.stringify({nativeFocus:{requiredForPhase5Signoff:true,visibleExceptionAuthorized:true}})); // NEW
 const sourceRoot=require('./helpers/responsiveness-sources.cjs').captureSources(project,path.join(directory,'sources')),candidateHash=require('../scripts/check-coordinator-qualification.cjs').verifyRuntime(project,sourceRoot),result=proof.result;result.hashes={}; // NEW
 for(const name of ['events.ndjson','stderr.log','report.json','report.md','runtime-evidence.log']){const bytes=name==='report.json'?JSON.stringify({status:'passed',counts:result.counts}):'synthetic gate fixture';await fs.writeFile(path.join(directory,'execution',name),bytes);result.hashes[name]=hash(bytes);} // NEW
 const observation=JSON.stringify(proof.observation),cleanup=JSON.stringify(proof.cleanup);await fs.writeFile(path.join(directory,'fixture/native-focus.json'),observation);await fs.writeFile(path.join(directory,'fixture/owned-daemons/daemon-tracker-exit.json'),cleanup); // NEW
 await fs.writeFile(path.join(directory,'summary.json'),JSON.stringify({stage:'native-focus',status:'passed',sourceStable:true,result,nativeFocus:{candidateHash,observationSha256:hash(observation),cleanupSha256:hash(cleanup)}})); // NEW
 assert.equal((await nativeFocusQualification(project)).status,'passed');await fs.appendFile(path.join(directory,'fixture/native-focus.json'),' ');assert.equal((await nativeFocusQualification(project)).status,'blocked');await fs.writeFile(path.join(directory,'fixture/native-focus.json'),observation); // NEW
 await fs.appendFile(path.join(project,'package-lock.json'),'changed');assert.equal((await nativeFocusQualification(project)).status,'blocked');await fs.writeFile(path.join(project,'package-lock.json'),'fixture'); // NEW
 const newer=path.join(root,'native-focus-2026-11-20T01-00-00-000Z');await fs.mkdir(newer);await fs.writeFile(path.join(newer,'summary.json'),JSON.stringify({stage:'native-focus',sourceStable:false,result:{status:'failed'}}));assert.equal((await nativeFocusQualification(project)).status,'blocked'); // NEW
}); // NEW

test('accumulated evidence rejects missing or stale dependency reviews',()=>{ // NEW
 const input={file:'fixture.test.mjs',reportSha256:'raw-report',changes:['src/main/changed.js'],current:{'src/main/changed.js':'current'}}; // NEW
 assert.equal(dependencyDecision(input).accepted,false); // NEW
 const review={file:input.file,reportSha256:input.reportSha256,dependencies:input.current,reason:'Only unrelated setup changed; exercised commands are identical',evidence:['focused setup repair report']}; // NEW
 assert.equal(dependencyDecision({...input,reviews:[review]}).accepted,true); // NEW
 assert.equal(dependencyDecision({...input,reviews:[{...review,reportSha256:'superseded'}]}).accepted,false); // NEW
 assert.equal(dependencyDecision({...input,reviews:[{...review,dependencies:{'src/main/changed.js':'old'}}]}).accepted,false); // NEW
 assert.equal(dependencyDecision({...input,reviews:[{...review,evidence:[]}]}).accepted,false); // NEW
}); // NEW
