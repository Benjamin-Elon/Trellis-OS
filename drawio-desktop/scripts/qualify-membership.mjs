/** Sequential, fail-fast qualification. Keep only structured, non-identifying test evidence. */ // NEW
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const root=path.join(cwd,'.test-artifacts','membership',new Date().toISOString().replace(/[:.]/g,'-'));
fs.mkdirSync(root,{recursive:true});
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true,maxBuffer:8e6}).trim();
// NEW: a dirty checkout needs content fingerprints as well as its commit and changed paths.
const hash = text => createHash('sha256').update(text).digest('hex');
const changes = git('ls-files','--modified','--others','--exclude-standard','--','.').split('\n').filter(Boolean);
const files = [...new Set([...changes,...git('diff','--cached','--name-only','--relative','--','.').split('\n').filter(Boolean)])];
const fingerprints = Object.fromEntries(files.filter(name=>/\.(?:js|mjs|cjs|html|css|json)$/.test(name))
    .map(name=>[name,fs.existsSync(path.join(cwd,name)) ? hash(fs.readFileSync(path.join(cwd,name))) : null]));
const report={started:new Date().toISOString(),fingerprints,revision:git('rev-parse','HEAD'),changes:git('status','--short','--','.').split('\n'),checks:[]};
const save=()=>fs.writeFileSync(path.join(root,'results.json'),JSON.stringify(report,null,2));
console.log(root);save();
const suites={
    geographic:[20,['scripts/run-production-smoke.cjs'],{TRELLIS_GEOGRAPHIC_TEST:'1'}],
    field:[10,['scripts/run-production-smoke.cjs'],{}],
    peers:[3,['--test','--test-reporter=tap','--test-name-pattern=geographic publication','test/trellis-garden-communities-runtime.test.mjs'],{TRELLIS_SYNCTHING_RUNTIME_TEST:'1'}]
};
for(const name of process.argv.slice(2)) {
    const [count,args,env]=suites[name];
    for(let attempt=1;attempt<=count;attempt++) {
        const started=Date.now();
        const result=spawnSync(process.execPath,args,{cwd,windowsHide:true,encoding:'utf8',maxBuffer:16e6,
            env:{...process.env,TRELLIS_GEOGRAPHIC_TEST:'0',TRELLIS_MEMBERSHIP_TRACE:'1',TRELLIS_MEMBERSHIP_QUALIFICATION:'1',...env}});
        let output=result.stdout+'\n'+result.stderr;
        // NEW: the active editor projects saved work. The automatic provider owns signed phone delivery and receipts.
        let providerPassed=false;
        if(name==='field' && result.status===0 && output.includes('"workerAcknowledgement":true')) {
            const provider=spawnSync(process.execPath,['--test','--test-reporter=tap','test/trellis-field-processing.test.mjs'],{cwd,encoding:'utf8',windowsHide:true,maxBuffer:16e6});
            providerPassed=provider.status===0 && /# pass 1\b/.test(provider.stdout) && /# skipped 0\b/.test(provider.stdout);
            output+='\n'+provider.stdout+'\n'+provider.stderr;
        }
        const trace=output.split(/\r?\n/).map(line=>line.replace(/^# /,'')).filter(line=>line.startsWith('MEMBERSHIP ')).map(line=>JSON.parse(line.slice(11)));
        const failure=output.split(/\r?\n/).find(line=>line.startsWith('PRODUCTION_FAILURE_STATE: '));
        if(failure) {
            const state=JSON.parse(failure.slice(failure.indexOf('{')));
            console.log('Failure status',state.loggedIn,state.modified,String(state.status).slice(0,160));
        }
        const errors=output.match(/Verified project membership is required|verification was canceled|Renderer:|Uncaught|Error occurred in handler|Map membership changed|timed out|duplicate save|missing acknowledgement/gi)||[];
        const complete=name==='peers'?/# pass 1\b/.test(output)&&/# skipped 0\b/.test(output) &&
            output.includes('Four-peer publication checks complete') && output.includes('RUNTIME_CLEANUP:') &&
            !/RUNTIME_PROFILE_RETAINED|NATIVE_DIRECTORY_REFRESH|# cancelled [1-9]/.test(output):
            output.includes('PRODUCTION_CLEANUP: {"code":0,"ownedChildrenAlive":0}') &&
            (name==='geographic'?output.includes('PASS production geographic'):providerPassed && output.includes('"replayChecked":true')&&output.includes('"draftPreserved":true'));
        const passed=result.status===0 && !errors.length && complete;
        const cleanup=output.split(/\r?\n/).filter(line=>/^PRODUCTION_(DRAIN|CLEANUP):|^Production smoke cleanup/.test(line));
        const peerSteps=output.split(/\r?\n/).filter(line=>line.startsWith('# RUNTIME_PHASE: ')).map(line=>{
            const step=JSON.parse(line.slice(line.indexOf('{')));
            return {label:step.label.replace(/^(Carol|Bob) /, 'Recipient '),phase:step.phase,outcome:step.outcome,elapsedMs:step.elapsedMs}; // NEW: omit profile and participant names.
        });
        const check={peerSteps,cleanup,providerPassed,name,attempt,started,duration:Date.now()-started,exit:result.status,passed,errors,trace,
            stages:output.split(/\r?\n/).filter(line=>line.startsWith('SMOKE_STAGE: ')),
            digest:createHash('sha256').update(output).digest('hex')};
        report.checks.push(check);save();
        console.log(name,attempt,passed?'PASS':'FAIL',check.duration,errors,check.stages.at(-1));
        if(!passed) {
            console.error(cleanup);
            console.error(output.split(/\r?\n/).filter(line=>/^(Error|Renderer:|\s*error:|\s*at |AssertionError|not ok|\{ message:|Production smoke timed out|\[Error)/.test(line)).join('\n').slice(-1400));
            process.exit(1);
        }
    }
}
