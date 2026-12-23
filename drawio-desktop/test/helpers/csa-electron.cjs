/** Hidden Chromium CSA screen checks use disclosed service fixtures. */ // NEW
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const project = path.resolve(__dirname, '../..'), plugins = path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins');
const profile = path.join(app.getPath('temp'), 'trellis-csa-ui-' + process.pid);
fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile);
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu');
app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1200, height: 950, webPreferences: { sandbox: false, backgroundThrottling: false } });
    const run = code => win.webContents.executeJavaScript(code);
    async function until(expression) { const deadline = Date.now() + 10000; while (Date.now() < deadline) { if (await run(expression)) return; await new Promise(resolve => setTimeout(resolve, 30)); } throw new Error('Timed out waiting for ' + expression); }
    try {
        const html = path.join(profile, 'fixture.html'); fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><body><button id="anchor">The Grand Exchange</button><textarea id="underlying">Existing plan draft</textarea>');
        await win.loadFile(html);
        await run(String.raw`
            window.actor='alice';window.season=null;window.calls=[];window.failMessage=false;window.alert=message=>{throw Error(message)};window.confirm=()=>true;
            window.garden={diagramId:'source',gardenId:'garden',name:'Producer garden',canTrade:true};
            window.trellisIdentity={getSession:async()=>({identityId:actor,generation:actor==='alice'?1:2})};
            window.button=text=>[...document.querySelectorAll('button')].find(node=>node.textContent===text);
            window.field=text=>[...document.querySelectorAll('label')].find(node=>node.querySelector('span')?.textContent===text)?.querySelector('input,select,textarea');
            window.trellisInventories={list:async()=>({gardens:actor==='alice'?[garden]:[]}),csaPreview:async input=>({garden:input.garden,year:2027,capacity:2,pickups:[{id:'pickup-2027-06-01',plannedDate:'2027-06-01',recipe:[]}]})};
            window.trellisExchange={
                status:async()=>({identityId:actor,qualified:true,online:true,available:true,currency:'USD',workflows:{csa:true}}),
                list:async()=>({communities:[{id:'community',name:'Community'}],agreements:[],discovery:{offers:[],wants:[],programs:[]}}),
                csaPending:async()=>({actions:[]}),
                csaList:async input=>({offers:season&&input?.communityId?[{...season,csaRoute:{},operator:'alice',pickupDates:[{id:'pickup-2027-06-01',date:'2027-06-01'}]}]:[],enrollments:season&&(actor==='alice'||season.enrollments.length)?[{seasonId:season.id,owner:actor==='alice',season:actor==='alice'?{...season,enrollments:Object.fromEntries(season.enrollments.map(row=>[row.id,row]))}:{...season,pickups:season.pickups.map(row=>({...row,location:season.enrollments[0]?.status==='accepted'?row.location:undefined}))}}]:[],errors:[]}),
                csaRead:async input=>({owner:actor==='alice',previewDigest:'fixture-forecast',previewRows:[{date:'2027-06-01',crop:'Tomato',available:1,required:2,shortage:1,unit:'kg'}],page:{entries:[{actor:'alice',text:'Private fixture reply'}],next:0},season:actor==='alice'?{...season,enrollments:Object.fromEntries(season.enrollments.map(row=>[row.id,row]))}:season}),
                command:async input=>{
                    calls.push(structuredClone(input));
                    if(input.kind==='csa.publish')season={...input.data,id:input.data.id,state:'active',visible:true,offerRevision:1,enrollments:[],activity:{count:0,read:0},activityByEnrollment:{},pickups:[{id:'pickup-2027-06-01',plannedDate:'2027-06-01',date:'2027-06-01',location:input.data.location,window:{opensAt:1,closesAt:2}}]};
                    if(input.kind==='csa.request')season.enrollments.push({id:input.data.id,member:'bob',sizeId:input.data.sizeId,count:input.data.count,status:'requested',quote:{total:10,currency:'USD'}});
                    if(input.kind==='csa.decide')season.enrollments[0].status='accepted';
                    if(input.kind==='csa.withdraw')season.visible=false;
                    if(input.kind==='csa.republish')season.visible=true;
                    if(input.kind==='csa.end')season.state='ended';
                    if(input.kind==='csa.message'&&failMessage)throw Error('Delivery is still uncertain.');
                    return {state:'accepted',seasonId:season.id,operationId:'fixture-operation'};
                }
            };void 0;
        `);
        await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-garden-picker.js'), 'utf8'));
        for (const name of ['Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) await run(fs.readFileSync(path.join(plugins, name), 'utf8'));
        await run('TrellisInventories.openExchange({publishCsa:true});void 0;');
        await until("!!field('CSA community')"); await run("field('CSA community').value='community';field('CSA community').dispatchEvent(new Event('change'));void 0;");
        await until("!!field('Producer garden')");
        await run("field('Producer garden').value='0';field('Saved plan year').value='2027';button('Preview saved CSA plan').click();void 0;");
        await until("document.body.textContent.includes('1 pickups')");
        await run("field('Season name').value='Summer season';field('Private pickup address').value='PRIVATE CSA ADDRESS';field('I confirm the original currency and per-pickup prices').checked=true;button('Publish CSA season').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.publish')&&!!field('Enrollment')");
        assert.equal(await run("calls.find(row=>row.kind==='csa.publish').data.year"), 2027);
        await run("button('Close').click();actor='bob';TrellisInventories.openExchange({communityId:'community',publishCsa:true});void 0;");
        await until("!!button('Request CSA enrollment')");
        assert.equal(await run("!!field('Producer garden')"), false);
        await run("button('Request CSA enrollment').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.request')&&!!field('Private CSA message')");
        assert.equal(await run("document.body.textContent.includes('PRIVATE CSA ADDRESS')"), false);
        await run("button('Close').click();actor='alice';TrellisInventories.openExchange({communityId:'community',publishCsa:true});void 0;");
        await until("!!button('Accept CSA request')"); await run("button('Accept CSA request').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.decide')&&!button('Accept CSA request')");
        await run("button('Close').click();actor='bob';TrellisInventories.openExchange({communityId:'community',publishCsa:true});void 0;");
        await until("!!button('Report collection')");
        await run("button('My subscriptions').click();[...document.querySelectorAll('button')].find(node=>node.textContent.startsWith('Open pickup · ')).click();void 0;"); await until("!!field('Private CSA message')?.offsetParent"); // CHANGE: open the selected calendar pickup before interacting with its private subscription controls.
        assert.equal(await run("document.body.textContent.includes('PRIVATE CSA ADDRESS')"), true);
        await run("window.message=field('Private CSA message');message.value='Retain my private draft';message.dispatchEvent(new Event('input'));message.focus();failMessage=true;button('Send CSA message').click();void 0;");
        await until("document.body.textContent.includes('Delivery is still uncertain.')");
        assert.equal(await run('document.activeElement===message'), true);
        assert.equal(await run('message.value'), 'Retain my private draft');
        assert.equal(await run("document.getElementById('underlying').value"), 'Existing plan draft');
        await run("failMessage=false;button('Send CSA message').click();void 0;");
        await until("document.body.textContent.includes('Private fixture reply')");
        assert.equal(await run("field('Private CSA message').value"), '');
        await run("button('Report collection').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.collect'&&!row.data.confirm)");
        await run("button('Close').click();actor='alice';TrellisInventories.openExchange({communityId:'community',publishCsa:true});void 0;");
        await until("!!button('Preview future allocations')");
        await run("button('Preview future allocations').click();void 0;");
        await until("document.body.textContent.includes('shortage 1.00 kg')");
        await run("button('Apply previewed allocations').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.apply')");
        assert.equal(await run("calls.find(row=>row.kind==='csa.apply').data.previewDigest"), 'fixture-forecast');
        await run("button('Confirm collection').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.collect'&&row.data.confirm)");
        await run("field('Correction reason').value='Review of the original pickup';button('Correct collection record').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.collection.correct')");
        await run("field('Private bulk message').value='Bags are available';button('Message accepted subscribers').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.bulk')");
        await run("field('Closure reason').value='A replacement season follows';field('Closure announcement').value='Please review the new offer';button('Close season').click();void 0;");
        await until("calls.some(row=>row.kind==='csa.end')&&document.body.textContent.includes('ended')");
        await run("field('Producer garden').value='0';field('Saved plan year').value='2027';button('Preview saved CSA plan').click();void 0;");
        await until("document.body.textContent.includes('1 pickups')");
        await run("field('Season name').value='Replacement season';field('Private pickup address').value='NEW ADDRESS';field('I confirm the original currency and per-pickup prices').checked=true;button('Publish CSA season').click();void 0;");
        await until("calls.filter(row=>row.kind==='csa.publish').length===2");
        assert.notEqual(await run("calls.filter(row=>row.kind==='csa.publish')[0].data.id"), await run("calls.filter(row=>row.kind==='csa.publish')[1].data.id"));
        console.log('CSA_UI_RESULT:' + JSON.stringify({ serviceFixtures: true, publication: true, enrollment: true, ownerDecision: true, privateAddress: true, retainedDraft: true, privateThread: true, forecast: true, collection: true, correction: true, bulk: true, closureAndReplacement: true }));
        win.destroy(); app.exit(0);
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); }
});
