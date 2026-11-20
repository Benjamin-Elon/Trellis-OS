/** Focused Activity UI; production-service transport is exercised separately. */ // NEW
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'); // NEW
const {spawnSync}=require('node:child_process'); // NEW
test('mixed Activity paging, seed and CSA targets, preferences and interrupted drafts work in Chromium',{timeout:125000},()=>{ // NEW
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE; // NEW
 const result=spawnSync(require('electron'),[path.join(__dirname,'helpers/activity-inbox-electron.cjs')],{env,windowsHide:true,encoding:'utf8',timeout:120000}); // NEW
 assert.equal(result.error,undefined,result.stderr||result.stdout);assert.equal(result.status,0,result.stderr||result.stdout);assert.match(result.stdout,/ACTIVITY_UI_RESULT:/); // NEW
 const evidence=JSON.parse(result.stdout.match(/ACTIVITY_UI_RESULT:(.*)/)[1]); // NEW
 const restarted=spawnSync(require('electron'),[path.join(__dirname,'helpers/activity-inbox-electron.cjs'),'--preferences-profile='+evidence.profile],{env,windowsHide:true,encoding:'utf8',timeout:20000}); // NEW
 assert.equal(restarted.error,undefined,restarted.stderr||restarted.stdout);assert.equal(restarted.status,0,restarted.stderr||restarted.stdout);assert.match(restarted.stdout,/ACTIVITY_RESTART_RESULT:passed/); // NEW
}); // NEW
