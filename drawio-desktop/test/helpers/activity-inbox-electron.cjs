/** Phase 4 Chromium uses production index and renderer with disclosed service fixtures. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow, ipcMain } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'), output = path.join(project, '.test-artifacts/exchange-completion/phase4'); // NEW
const probeProfile = process.argv.find(value=>value.startsWith('--preferences-profile='))?.slice('--preferences-profile='.length); // NEW
const profile = probeProfile || path.join(app.getPath('temp'), 'trellis-activity-ui-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.whenReady().then(async () => { // CHANGE
 const { createExchangeActivityIndex } = await import(pathToFileURL(path.join(project, 'src/main/trellis-exchange-activity-index.js'))); // NEW
 const { createExchangeNotifications } = await import(pathToFileURL(path.join(project, 'src/main/trellis-exchange-notifications.js'))); // NEW
 const { exchangeProjectAvailability } = await import(pathToFileURL(path.join(project,'src/main/trellis-exchange-availability.js'))); // NEW
 const { default: Store } = await import('electron-store'); // NEW
 const session = { identityId:'bob', generation:1 }, index = createExchangeActivityIndex(); // NEW
 const preferences = createExchangeNotifications({ store:new Store({name:'trellis-exchange-notifications'}), Notification:class {} }); // CHANGE: hidden preference checks do not emit OS notifications.
 if(probeProfile){assert.equal(preferences.preferences('bob').desktop,true);assert.equal(preferences.preferences('alice').desktop,false);console.log('ACTIVITY_RESTART_RESULT:passed');app.exit(0);return;} // NEW: a second app process verifies persisted identity-scoped preferences.
 const rows = [{id:'seed-target',type:'trade',garden:'Receiving garden',at:100,unread:2,action:'trade.handover',line:0,status:'Confirm handover of the agreed seed line.'},{id:'csa-target',type:'enrollment',seasonId:'season',enrollmentId:'enrollment',pickupId:'pickup-second',garden:'Summer CSA',at:99,unread:1,action:'csa.collect',status:'Report collection for this pickup.'},...Array.from({length:30},(_,i)=>({id:'other-'+i,type:'trade',garden:'Other '+i,at:i,unread:0,status:'Waiting for the other owner.'}))]; // NEW
 const replace = () => index.replace(session,new Map(rows.map(row=>[row.id,{row,expires:Date.now()+600000,authorized:()=>true}])),true); replace(); // NEW
 ipcMain.handle('phase4-inbox',(_event,input)=>{if(input.invalidate){rows.push({id:'arrival',type:'trade',at:101,unread:1,garden:'New arrival',status:'Pending owner approval.'});replace();return;}try{return index.page(session,input);}catch(error){return {fixtureError:{code:error.code,message:error.message}};}}); // NEW
 ipcMain.handle('phase4-preferences',(_event,input)=>preferences.preferences('bob',input.desktop)); // NEW
 const win = new BrowserWindow({show:false,width:1200,height:950,webPreferences:{nodeIntegration:true,contextIsolation:false,sandbox:false,backgroundThrottling:false}}); // NEW
 win.webContents.on('console-message', (_event, _level, message) => console.error('RENDERER:', message)); // NEW
 const run = code => win.webContents.executeJavaScript(code); // NEW
 async function until(expression){const end=Date.now()+12000;while(Date.now()<end){if(await run(expression))return;await new Promise(resolve=>setTimeout(resolve,30));}throw Error('Timed out: '+expression);} // NEW
 try { // NEW
  const html=path.join(profile,'fixture.html');fs.writeFileSync(html,'<!doctype html><meta charset="utf-8"><body><button id="anchor">The Grand Exchange</button><textarea id="underlying">Existing saved-plan draft</textarea>');await win.loadFile(html); // NEW
  await run(String.raw`
   const {ipcRenderer}=require('electron');
   window.calls=[];window.readWrites=[];window.lookups=[];window.listeners=[];window.outcome='pending';window.failPaging=false;
   window.button=text=>[...document.querySelectorAll('button')].find(node=>node.textContent===text);
   window.field=text=>[...document.querySelectorAll('label')].find(node=>node.querySelector('span')?.textContent===text)?.querySelector('select,input,textarea');
   window.garden={diagramId:'bob-project',gardenId:'garden',name:'Receiving garden',canTrade:true};
   window.season={id:'season',name:'Summer CSA',state:'active',currency:'USD',sizes:[{id:'base',name:'Base',multiplier:1,price:10}],pickups:[{id:'pickup-first',date:'2027-06-01'},{id:'pickup-second',date:'2027-06-15'}],enrollments:[{id:'enrollment',member:'bob',status:'accepted',quote:{total:20,currency:'USD'}}],activityByEnrollment:{enrollment:{bob:{count:2,read:0,reminderVersion:0}}}};
   window.trellisIdentity={getSession:async()=>({identityId:'bob',generation:1})};
   window.trellisInventories={list:async()=>({gardens:[garden]})};
   window.trellisExchange={
    status:async()=>({identityId:'bob',qualified:true,online:true,available:!window.fixtureReason,reason:window.fixtureReason||'',currency:'USD',workflows:{activity:true,csa:true,privateCoordination:true,seedRequests:true}}), // NEW
    list:async input=>input?.agreementId?{activity:{through:'signed-cutoff',unread:2},trades:[{id:input.agreementId,status:'accepted',parties:['bob','alice'],approvals:['bob','alice'],partyGardens:{bob:[garden]},termsDigest:'b'.repeat(64),lines:[{from:garden,to:{diagramId:'other',gardenId:'source'},seeds:5}],handovers:[],receipts:[]}]}:{communities:[{id:'community',name:'Community'}],agreements:[],discovery:{offers:[],wants:[],programs:[]}},
    inbox:async input=>{if(failPaging)throw Error('Source temporarily disconnected.');const result=await ipcRenderer.invoke('phase4-inbox',input||{});if(result.fixtureError)throw Object.assign(Error(result.fixtureError.message),{code:result.fixtureError.code});return result;},
    notifications:input=>ipcRenderer.invoke('phase4-preferences',input||{}),onStatus:callback=>{listeners.push(callback);return()=>{listeners=listeners.filter(fn=>fn!==callback)};},
    thread:async()=>({entries:[],next:null}),markRead:async()=>({unread:0}),
    ackActivity:async input=>{readWrites.push(structuredClone(input));return {state:'accepted'};},
    operationStatus:async input=>{lookups.push(input);return {state:outcome};},
    command:async input=>{calls.push(structuredClone(input));if(input.kind==='message'||input.kind==='trade.handover')throw Error('Reply was lost after submission.');if(input.kind==='csa.message')throw Error('CSA coordinator is reconnecting.');return {state:'accepted'};},
    csaPending:async()=>({actions:[]}),csaRetry:async()=>({state:'accepted'}),csaList:async()=>({offers:[],enrollments:[],errors:[]}),csaRead:async()=>({owner:false,season,page:{entries:[],next:0}})
   };void 0;
  `); // NEW
  for(const name of ['Trellis_Allocation_Core.js','Trellis_Seeds_Core.js','Trellis_Exchange_Core.js','Trellis_Inventories.js'])await run(fs.readFileSync(path.join(project,'drawio/src/main/webapp/plugins/garden_planner_plugins',name),'utf8')); // NEW
  await run('TrellisInventories.openExchange({activity:true});void 0;'); // NEW
  await until("!!button('CSA enrollment · Summer CSA')&&!!field('CSA community')"); // NEW
  assert.equal(await run("field('Desktop notifications on this computer').checked"),false); // NEW
  const readiness=[exchangeProjectAvailability({}, {community:{binding:{communityId:'community',generation:'one'}}},{}).reason,exchangeProjectAvailability({}, {},{},false).reason]; // NEW
  for(const reason of readiness){await run('window.fixtureReason='+JSON.stringify(reason)+';listeners.forEach(callback=>callback());void 0;');await until('document.body.textContent.includes('+JSON.stringify(reason)+')');} // NEW
  await run('window.fixtureReason="";listeners.forEach(callback=>callback());void 0;'); // NEW
  assert.ok(await run("[...document.querySelectorAll('[role=tab]')].some(n=>n.textContent==='Activity (2)')")); // NEW
  await run("button('More agreements').click();void 0;");await until("!!button('Seed agreement · Other 0')"); // NEW
  assert.equal(await run("document.querySelectorAll('[aria-label=Activity] .exchange-activity-list > li').length"),32); // CHANGE: paging spans attention groups without dropping agreements.
  await run("button('Refresh Activity').click();void 0;");await until("!button('More agreements').hidden"); // NEW
  await run("require('electron').ipcRenderer.invoke('phase4-inbox',{invalidate:true}).then(()=>button('More agreements').click());void 0;"); // NEW
  await until("!!button('Seed agreement · New arrival')");assert.equal(await run("document.querySelectorAll('[aria-label=Activity] .exchange-activity-list > li').length"),30); // CHANGE
  await run("button('Seed agreement · Receiving garden').click();void 0;"); // NEW
  await until("readWrites.length===1&&document.activeElement===button('Record whole handover · line 1')");assert.equal(await run("calls.length"),0); // NEW
  await run("window.message=field('Private message · Receiving garden');message.value='Preserve seed draft';message.dispatchEvent(new Event('input'));message.focus();button('Record whole handover · line 1').click();void 0;"); // NEW
  await until("calls.some(row=>row.kind==='trade.handover')&&lookups.length>0"); // NEW
  assert.equal(await run('document.activeElement===message'),true);assert.equal(await run('message.value'),'Preserve seed draft');assert.equal(await run("button('Retry exact trade action').disabled"),true); // NEW
  await run("button('Activity (3)').click();button('Refresh Activity').focus();failPaging=true;button('Refresh Activity').click();void 0;"); // NEW
  await until("document.body.textContent.includes('Source temporarily disconnected.')"); // NEW
  assert.equal(await run("document.activeElement===button('Refresh Activity')"),true);assert.equal(await run('message.value'),'Preserve seed draft'); // NEW
  await run("failPaging=false;button('Refresh Activity').click();void 0;");await until("!!button('CSA enrollment · Summer CSA')"); // NEW
  await run("button('CSA enrollment · Summer CSA').click();void 0;"); // NEW
  await until("document.activeElement===button('Report collection')&&calls.some(row=>row.kind==='csa.read')"); // NEW
  assert.equal(await run("field('Pickup').value"),'pickup-second');assert.equal(await run("field('Enrollment').value"),'enrollment');assert.equal(await run("calls.filter(row=>row.kind==='csa.collect').length"),0); // NEW
  await run("window.csaMessage=field('Private CSA message');csaMessage.value='Preserve CSA draft';csaMessage.dispatchEvent(new Event('input'));csaMessage.focus();button('Send CSA message').click();void 0;"); // NEW
  await until("document.body.textContent.includes('CSA coordinator is reconnecting.')"); // NEW
  assert.equal(await run('document.activeElement===csaMessage'),true);assert.equal(await run('csaMessage.value'),'Preserve CSA draft');assert.equal(await run("document.getElementById('underlying').value"),'Existing saved-plan draft'); // NEW
  await run("button('Activity (3)').click();field('Desktop notifications on this computer').click();void 0;");await until("field('Desktop notifications on this computer').checked&&!field('Desktop notifications on this computer').disabled"); // NEW
  const restored=new Store({name:'trellis-exchange-notifications'}),key=Buffer.from('bob').toString('base64url');assert.equal(restored.get(key),true); // NEW
  assert.equal(new Store({cwd:path.join(profile,'independent-computer'),name:'trellis-exchange-notifications'}).get(key),undefined);assert.equal(restored.get(Buffer.from('alice').toString('base64url')),undefined); // NEW
  fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'mixed-activity-ui.png'),(await win.webContents.capturePage()).toPNG()); // NEW
  console.log('ACTIVITY_UI_RESULT:'+JSON.stringify({serviceFixtures:true,productionIndex:true,profile,mixedRows:33,screenshot:path.join(output,'mixed-activity-ui.png')})); // CHANGE
  win.destroy();app.exit(0); // CHANGE: all Phase 4 UI tests stay hidden.
 }catch(error){console.error(error.stack||error);console.error(await run('document.body.innerText').catch(()=>''));win.destroy();app.exit(1);} // NEW
}); // NEW
