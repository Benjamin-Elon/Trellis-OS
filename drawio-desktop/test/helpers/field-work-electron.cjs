/** Exercise the shipped work UI with real offline storage/signatures and an isolated fixture transport. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
const { app, BrowserWindow } = require('electron');
const root = path.resolve(__dirname, '../..'), web = path.join(root, 'android-companion/www'), shared = path.join(root, 'drawio/src/main/webapp/js'), output = path.join(root, '.test-artifacts/field-work');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-field-work-'))); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE: match the working isolated Chromium harness on Windows.
let window, server; const errors = [], timer = setTimeout(() => { console.error('Field work UI timed out.'); app.exit(1); }, 120000);
const evaluate = code => window.webContents.executeJavaScript(code.includes('const ') && !code.trim().startsWith('(async()=>') ? '(()=>{' + code + '})()' : code); // CHANGE: fixture statement variables cannot collide across isolated evaluations.
async function until(code, label) { const end = Date.now() + 15000; while (!await evaluate(code)) { if (Date.now() > end) { console.error(await evaluate('({status:document.getElementById("status").textContent,main:document.getElementById("main").textContent})')); await capture('failure'); throw Error('Timed out: ' + label); } await new Promise(resolve => setTimeout(resolve, 40)); } } // CHANGE
const click = text => evaluate('(()=>{const button=[...document.querySelectorAll("button")].find(item=>item.textContent===' + JSON.stringify(text) + ');if(!button)throw Error("Missing button");button.click()})()');
const settle = () => evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
async function capture(name) { await settle(); fs.writeFileSync(path.join(output, name + '.png'), (await window.webContents.capturePage()).toPNG()); } // NEW

async function run() { // NEW
    await app.whenReady(); fs.mkdirSync(output, { recursive: true });
    server = http.createServer((request, response) => {
        if (request.url === '/native-fixture.js') { response.writeHead(200, { 'Content-Type': 'text/javascript' }).end('globalThis.testWrites=[];globalThis.testIncoming=[];globalThis.Capacitor={Plugins:{TrellisSync:{protectPending:async v=>({text:v.text}),unprotectPending:async v=>v,readRecords:async()=>({records:testIncoming,networkAvailable:false}),configureIdentity:async()=>({ok:true}),writeRecord:async value=>{testWrites.push(value);return{ok:true}},setWifiOnly:async()=>({ok:true})}}};'); return; }
        const name = request.url === '/' ? '/index.html' : request.url;
        if (name === '/TERMS.txt') { response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(fs.readFileSync(path.join(web, 'TERMS.txt'))); return; }
        const assets = name === '/shared/trellis-license.css' ? path.join(shared, '..', 'styles') : name.startsWith('/shared/') ? shared : web;
        const filename = path.join(assets, path.basename(name));
        if (!/\.(html|js|css)$/.test(filename) || !fs.existsSync(filename)) { response.writeHead(404).end(); return; }
        let content = fs.readFileSync(filename, 'utf8'); if (name === '/index.html') content = content.replace('<script src="shared/', '<script src="native-fixture.js"></script><script src="shared/');
        response.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html' }).end(content);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    window = new BrowserWindow({ show: false, width: 412, height: 920, webPreferences: { sandbox: false, backgroundThrottling: false } });
    window.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
    await window.loadURL('http://127.0.0.1:' + server.address().port + '/');
    await until('document.getElementById("main").textContent.includes("Scan desktop connection code")', 'initial app'); // CHANGE
    const { testLicense } = await import('./home-city.mjs');
    await evaluate(`(async()=>{
        const I=TrellisIdentityProtocol,{openStore}=await import('/field-store.js'),{shiftDay}=await import('/field-work-model.js'),db=await openStore(),keys=await I.keyPair(),identityId=crypto.randomUUID(),deviceId=crypto.randomUUID(),eventId=crypto.randomUUID(),vaultKey=crypto.getRandomValues(new Uint8Array(32));
        const credential=await I.protectPassword(vaultKey,'work-test-password',identityId+':'+eventId),event=await I.sign({schema:1,id:eventId,identityId,kind:'genesis',author:deviceId,parents:[],username:'Field tester',device:{id:deviceId,publicKey:keys.publicKey,name:'Hidden UI',kind:'android'},credential,time:Date.now()},keys.privateKey);
        const account={identityId,deviceId,username:'Field tester',events:[event],genesisHash:await I.fingerprint(event),vault:await I.seal(keys.privateKey,vaultKey,identityId+':'+deviceId)};vaultKey.fill(0);
        account.license = await I.sign({schema:1,kind:'license-acceptance',id:crypto.randomUUID(),identityId,author:deviceId,identityHeads:[eventId],time:Date.now(),license:${JSON.stringify(testLicense)}},keys.privateKey);
        const now=new Date(),today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');globalThis.testToday=today;
        const schedule=(start,order)=>({boardId:'board',boardLabel:'Garden work',startMinute:start,durationMinutes:30,order,closed:false});
        const task=(id,title,extra={})=>({id,title,instructions:'Remove weeds between the carrot rows. Pull by hand close to seedlings and avoid disturbing their roots.\\n\\nCheck the edges beside the path.',assignedToMe:true,canProgress:true,canAnnotate:true,annotation:'',versions:{},locations:['carrots'],responsibilities:['Garden care'],planningStartDay:shiftDay(today,-2),planningEndDay:shiftDay(today,2),assignedDay:null,schedule:null,progress:{state:'TODO',completedDay:null},...extra});
        const tasks=[task('water','Water tomatoes',{assignedDay:today,schedule:schedule(510,0),progress:{state:'DONE',completedDay:today}}),task('weed','Weed carrots',{assignedDay:today,schedule:schedule(540,1)}),task('beans','Harvest beans',{assignedDay:today,schedule:schedule(585,3),materials:[{id:'wood',name:'Mulch',unit:'L',amount:1000},{id:'posts',name:'Posts',unit:'each',amount:4}]}),task('hose','Repair hose',{assignedDay:today,locations:[]}),task('readonly','Inspect seedlings',{assignedDay:today,schedule:schedule(630,4),canProgress:false}),task('catchup','Check irrigation',{assignedDay:shiftDay(today,-1),schedule:schedule(480,0)}),task('courgettes','Harvest courgettes',{planningEndDay:today}),task('trees','Water young trees',{planningEndDay:shiftDay(today,1),locations:[]}),task('netting','Check brassica netting'),task('past','Past planting window',{planningStartDay:shiftDay(today,-4),planningEndDay:shiftDay(today,-2)}),task('undated','Undated work',{planningStartDay:'',planningEndDay:''}),task('future','Upcoming work',{planningStartDay:shiftDay(today,2),planningEndDay:shiftDay(today,5)})];
        const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
        const alert={id:'alert',authorUserId:'worker',authorName:'Maya',html:'<p>Check the carrot rows</p>',createdAt:Date.now(),updatedAt:Date.now(),resolvedAt:null,resolvedByUserId:null,resolvedByName:null,isAlert:true,observation:true,observedAt:Date.now(),photos:[]};
        const work={schema:1,kind:'field-work',agendaVersion:1,packageId:crypto.randomUUID(),diagramId:'garden',workerId:'worker',name:'Kitchen garden',exportedAt:Date.now(),tasks,breaks:[{id:'break',title:'Break',assignedDay:today,...schedule(570,2),durationMinutes:15}],gardens:[{id:'garden',png:canvas.toDataURL('image/png'),width:320,height:240,regions:[{id:'carrots',kind:'planting-group',x:20,y:20,width:80,height:200,label:'North carrots',details:{}}]}],acknowledgments:[],observations:{version:1,boards:[],tasks:[{id:'weed',source:{objectId:'carrots',alertId:'alert'},canDelete:false}],objects:[{id:'carrots',gardenId:'garden',label:'North carrots',canReport:true,editable:true,discussion:TrellisPermissionCore.encodeComments([alert]),comments:[alert]}]}};
        const key='work:'+identityId+':garden:worker';await db.put('account:'+identityId,account);await db.put('accounts',[identityId]);await db.put('selected-account',identityId);await db.put('work-index:'+identityId,[key]);await db.put(key,{work,display:work,pending:{schema:1,kind:'task-updates',diagramId:'garden',workerId:'worker',operations:[]},queued:[]});
    })()`);
    await window.reload(); await until('!!document.querySelector("input[type=password]")', 'installed identity');
    await evaluate('document.querySelector("input[type=password]").value="work-test-password"'); await click('Log in');
    await until('document.querySelectorAll("#work-list > .work-task").length===5', 'scheduled agenda'); await settle(); // CHANGE: catch-up rows intentionally exist inside a collapsed disclosure.
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#app-navigation button")].filter(item=>!item.hidden).map(item=>item.textContent)'), ['Communities', 'Messages', 'Exchange', 'Work']); // NEW
    await click('Communities'); await until('document.querySelector("main h2")?.textContent==="Communities"', 'communities destination'); // NEW
    assert.equal(await evaluate('document.getElementById("work-navigation").hidden'), true); await capture('communities'); // NEW
    await click('Messages'); await until('document.querySelector("main h2")?.textContent==="Messages"', 'messages destination'); // NEW
    await click('Exchange'); await until('document.querySelector("main h2")?.textContent==="Exchange"', 'exchange destination'); await capture('exchange'); // NEW
    await evaluate('document.querySelector("#identity button").click()'); assert.equal(await evaluate('document.querySelector("main h2").textContent'), 'Account'); // NEW
    const nativeBack = () => evaluate('window.dispatchEvent(new Event("trellisBack", {cancelable:true}))'); // NEW
    assert.equal(await nativeBack(), false); await until('document.querySelector("main h2")?.textContent==="Exchange"', 'Back from Profile');
    assert.equal(await nativeBack(), true, 'Root leaves the Android task available to background');
    await click('Work'); await until('document.querySelectorAll("#work-list > .work-task").length===5', 'returning to Work'); // NEW
    assert.equal(await evaluate('document.querySelectorAll(".work-break").length'), 1);
    assert.equal(await evaluate('document.querySelector("[data-task-id=readonly] .work-complete").disabled'), true);
    await capture('scheduled');
    for (const width of [360, 320, 768]) {
        window.setSize(width, 920); await settle();
        assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'), true, 'No horizontal overflow at ' + width);
        assert.equal(await evaluate('[...document.querySelectorAll(".work-complete")].every(item=>item.getBoundingClientRect().width>=44)'), true);
    }
    window.setSize(412, 920); await settle();
    await evaluate('document.querySelector("[data-task-id=beans] .work-complete").click();document.querySelector("[data-task-id=beans] .work-complete").click()');
    await until('document.querySelectorAll("dialog[open] input[type=number]").length===2','material quantities');
    assert.equal(await evaluate('document.querySelector("dialog input[type=number]").value'), '1000');
    await evaluate('document.querySelector("dialog input[type=number]").value="850"');
    await click('Complete task');
    await until('document.querySelector("[data-task-id=beans]")?.classList.contains("work-done")', 'optimistic completion');
    assert.equal(await evaluate('(async()=>{const{openStore}=await import("/field-store.js"),db=await openStore(),id=await db.get("selected-account"),r=await db.get((await db.get("work-index:"+id))[0]);return r.pending.operations.filter(op=>op.taskId==="beans").length})()'), 1);
    assert.deepEqual(await evaluate('(async()=>{const{openStore}=await import("/field-store.js"),db=await openStore(),id=await db.get("selected-account"),r=await db.get((await db.get("work-index:"+id))[0]);return r.pending.operations.find(op=>op.taskId==="beans").value.usage.map(line=>line.amount)})()'),[850,4]);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#work-list > .work-task")].map(item=>item.dataset.taskId)'), ['water', 'weed', 'beans', 'readonly', 'hose']); // CHANGE
    await evaluate('document.querySelector("[data-task-id=weed] .work-complete").click()'); await until('!!document.querySelector("dialog[open]")', 'linked alert prompt');
    await click('Cancel'); assert.equal(await evaluate('document.querySelector("[data-task-id=weed]").classList.contains("work-done")'), false);
    await evaluate('document.getElementById("work-unscheduled").click()'); await until('document.querySelectorAll("#work-list>section.work-section .work-task").length===3', 'window group'); // CHANGE
    await capture('unscheduled');
    await evaluate('const input=document.querySelector("input[type=search]");input.value="north carrots";input.dispatchEvent(new Event("input"))');
    assert.equal(await evaluate('[...document.querySelectorAll("#work-list .work-task")].some(item=>item.dataset.taskId==="trees")'), false);
    await evaluate('document.querySelector("input[type=search]").value="";document.querySelector("input[type=search]").dispatchEvent(new Event("input"));const select=document.querySelector("select[aria-label=\\"Planting group\\"]");select.value="none";select.dispatchEvent(new Event("change"))');
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#work-list .work-task")].map(item=>item.dataset.taskId)'), ['trees']);
    await evaluate('const select=document.querySelector("select[aria-label=\\"Planting group\\"]");select.value="";select.dispatchEvent(new Event("change"));document.getElementById("work-scheduled").click()');
    await settle(); await evaluate('window.scrollTo(0,200)'); const scroll = await evaluate('scrollY');
    await evaluate('document.querySelector("[data-task-id=weed] .work-task-open").click()'); await until('!!document.querySelector(".work-schedule-info")', 'detail screen'); await settle(); await capture('task-detail');
    await evaluate('const note=document.querySelector(".work-screen input");note.value="Finish edges near path";note.dispatchEvent(new Event("change"))');
    await until('testWrites.length===2', 'signed progress and note outbox');
    assert.equal(await nativeBack(), false); await settle(); assert.equal(await evaluate('scrollY'), scroll, 'Back restores work-list scroll.'); // CHANGE
    await evaluate('document.querySelector("[data-task-id=weed] .work-task-open").click()'); await click('Show planting groups'); await until('!!document.querySelector(".map-layer")', 'garden navigation');
    assert.equal(await nativeBack(), false); await until('!!document.querySelector(".work-schedule-info")', 'return to detail'); // CHANGE
    await evaluate(`(async()=>{
        const{openStore}=await import('/field-store.js'),db=await openStore(),id=await db.get('selected-account'),account=await db.get('account:'+id),I=TrellisIdentityProtocol,genesis=account.events[0],vault=await I.unlockPassword(genesis.payload.credential,'work-test-password',id+':'+genesis.payload.id),keys=await I.open(account.vault,vault,id+':'+account.deviceId),record=await db.get((await db.get('work-index:'+id))[0]);vault.fill(0);
        const work=TrellisFieldProtocol.mergeUpdates(record.work,record.pending).work;work.packageId=crypto.randomUUID();work.exportedAt=Date.now()+100;const refreshed=TrellisFieldProtocol.refreshWork(work,record.pending);await db.put((await db.get('work-index:'+id))[0],{...record,work,display:refreshed.work,pending:refreshed.pending}); // CHANGE: received-package fixture; automatic authenticated transport has its own integration suite.
    })()`);
    await evaluate('document.querySelector("#identity button").click()'); await click('Sync now'); await until('document.getElementById("status").textContent.startsWith("Offline.")', 'signed snapshot accepted');
    await evaluate('document.getElementById("work-tab").click()'); await until('document.getElementById("main").textContent.includes("Saved on desktop.")', 'desktop acknowledgment');
    assert.equal(await evaluate('document.querySelector(".work-screen input").value'), 'Finish edges near path');
    assert.equal(await evaluate('document.querySelector(".work-schedule-info").textContent.includes("09:00–09:30")'), true);
    await click('‹ Back to work'); // CHANGE
    await evaluate('const hide=document.querySelector(".work-hide-completed input");hide.checked=true;hide.dispatchEvent(new Event("change"))'); // NEW
    assert.equal(await evaluate('!!document.querySelector("[data-task-id=beans]")'), false); // NEW
    await evaluate('const hide=document.querySelector(".work-hide-completed input");hide.checked=false;hide.dispatchEvent(new Event("change"));document.querySelector("[data-task-id=weed] .work-task-open").click()'); // NEW
    await click('View originating alert'); await until('document.getElementById("main").textContent.includes("Check the carrot rows")', 'originating alert'); // NEW
    await evaluate('document.getElementById("work-tab").click()'); await until('!!document.querySelector(".work-schedule-info")', 'return from alert'); // NEW
    await click('‹ Back to work'); await evaluate('document.getElementById("work-unscheduled").click()');
    await evaluate('document.querySelectorAll(".work-week-days button")[6].click()'); await settle();
    assert.equal(await evaluate('document.getElementById("work-unscheduled").getAttribute("aria-selected")'), 'true');
    // A received legacy snapshot preserves the selected day and work subtab. // CHANGE
    const selectedDay = await evaluate('document.querySelector(".work-week-days button[aria-pressed=true]").getAttribute("aria-label")'); // NEW
    await evaluate(`(async()=>{ // NEW
        const{openStore}=await import('/field-store.js'),db=await openStore(),id=await db.get('selected-account'),account=await db.get('account:'+id),I=TrellisIdentityProtocol,genesis=account.events[0],vault=await I.unlockPassword(genesis.payload.credential,'work-test-password',id+':'+genesis.payload.id),keys=await I.open(account.vault,vault,id+':'+account.deviceId),record=await db.get((await db.get('work-index:'+id))[0]);vault.fill(0);
        const work=structuredClone(record.work);delete work.agendaVersion;delete work.breaks;for(const task of work.tasks){task.plannedDay=task.planningStartDay;task.plannedEnd=task.planningEndDay;}work.packageId=crypto.randomUUID();work.exportedAt=record.work.exportedAt+1;
        const refreshed=TrellisFieldProtocol.refreshWork(work,record.pending);await db.put((await db.get('work-index:'+id))[0],{...record,work,display:refreshed.work,pending:refreshed.pending}); // CHANGE
    })()`);
    await evaluate('document.querySelector("#identity button").click()'); await click('Sync now'); await evaluate('document.getElementById("work-tab").click()'); // NEW
    await until('document.getElementById("main").textContent.includes("This package only contains planning dates.")', 'legacy package recovery'); // NEW
    assert.equal(await evaluate('document.querySelector(".work-week-days button[aria-pressed=true]").getAttribute("aria-label")'), selectedDay); // NEW
    assert.equal(await evaluate('document.getElementById("work-unscheduled").getAttribute("aria-selected")'), 'true'); // NEW
    assert.equal(await evaluate('document.querySelectorAll(".work-task").length'), 12); // NEW
    await evaluate('(async()=>{const{openStore}=await import("/field-store.js"),db=await openStore(),id=await db.get("selected-account");await db.put("work-index:"+id,[]);await db.put("navigation:"+id,"work")})()'); await window.reload(); // NEW
    await until('document.querySelector("main h2")?.textContent==="Communities"', 'participant without field packages'); // NEW
    assert.equal(await evaluate('document.getElementById("work-root-tab").hidden'), true); await capture('participant-navigation'); // NEW
    await evaluate('document.querySelector("#identity button").click()'); await click('Log out'); await until('!!document.querySelector("input[type=password]")', 'logout boundary'); // NEW
    assert.equal(await evaluate('document.getElementById("app-navigation").hidden'), true); assert.equal(await evaluate('document.getElementById("work-navigation").hidden'), true); // NEW
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'checks.json'), JSON.stringify({ passed: true, widths: [320, 360, 412, 768], assertions: ['agenda and breaks', 'permission controls', 'duplicate completion', 'completed row position', 'linked alert prompt', 'planning groups', 'location search and filter', 'detail/map/back navigation', 'scroll restoration', 'signed offline edits', 'received package fixture', 'day/tab retention', 'conditional Work navigation', 'logout boundary'], errors }, null, 2)); // CHANGE: real encrypted delivery is checked by the separate field processing suite.
    console.log('Field work UI passed; screenshots and checks: ' + output);
}
run().then(() => { clearTimeout(timer); window?.destroy(); server?.close(); app.exit(0); }, error => { console.error(error.stack); console.error(errors); clearTimeout(timer); window?.destroy(); server?.close(); app.exit(1); }); // NEW
