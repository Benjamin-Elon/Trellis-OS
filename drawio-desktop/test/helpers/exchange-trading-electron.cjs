/** Chromium checks use service fixtures; native suites separately verify the production services. */ // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), output = path.join(project, '.test-artifacts/exchange-trading'); // CHANGE
const profile = path.join(app.getPath('temp'), 'trellis-exchange-trading-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1100, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const run = code => win.webContents.executeJavaScript(code), delay = ms => new Promise(resolve => setTimeout(resolve, ms)); // CHANGE
    async function waitFor(expression, label) { // CHANGE
        const deadline = Date.now() + 15000; while (Date.now() < deadline) { if (await run(expression)) return; await delay(50); } throw Error('Timed out: ' + label); // CHANGE
    } // CHANGE
    try { // CHANGE
        const html = path.join(profile, 'fixture.html'); fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><body><button id="anchor">The Grand Exchange</button><textarea id="underlying">Unsaved annual plan</textarea></body>'); await win.loadFile(html); // CHANGE
        await run(String.raw` // CHANGE
            window.garden={diagramId:'project',pageId:'page',gardenId:'garden',name:'Kitchen garden',canTrade:true}; // CHANGE
            window.commands=[];window.lookups=[];window.outcome='pending';window.alert=()=>{};window.confirm=()=>true; // CHANGE
            window.trellisIdentity={getSession:async()=>({identityId:'alice'})}; // CHANGE
            window.trellisInventories={list:async()=>({gardens:[garden]}),read:async()=>({garden,canEdit:true,canTrade:true,references:{},seeds:{items:[]},plans:{}})}; // CHANGE
            window.trellisExchange={ // CHANGE
                status:async()=>({identityId:'alice',qualified:true,online:true,available:true,workflows:{seedRequests:true,privateCoordination:true}}), // CHANGE
                list:async input=>input?.communityId?{discovery:{offers:[{id:'offer',owner:'bob',name:'Basil',cropRef:'basil',seeds:12,garden:{diagramId:'bob-project',gardenId:'source'},area:'North district',listingDigest:'a'.repeat(64),terms:{kind: 'sale', price: { amount: 0 }}}],wants:[]}}:input?.agreementId?{trades:[{id:'trade',status:'accepted',parties:['alice','bob'],approvals:['alice','bob'],partyGardens:{alice:[garden]},termsDigest:'b'.repeat(64),lines:[{from:garden,to:{diagramId:'bob-project',gardenId:'source'},seeds:5}],handovers:[],receipts:[]}]}:{communities:[{id:'community',name:'Community'}],agreements:[{id:'trade',name:'Kitchen garden',garden}]}, // CHANGE
                command:async input=>{commands.push(structuredClone(input));throw Object.assign(Error('Connection changed after submission.'),{code:'EXCHANGE_OFFLINE'});}, // CHANGE
                operationStatus:async input=>{lookups.push(structuredClone(input));return {state:outcome,operationId:input.operationId};}, // CHANGE
                thread:async()=>({entries:[],next:null}),markRead:async()=>({unread:0}) // CHANGE
            }; // CHANGE
            window.button=text=>[...document.querySelectorAll('button')].find(node=>node.textContent===text); // CHANGE
            window.field=text=>[...document.querySelectorAll('label')].find(node=>node.querySelector('span')?.textContent===text)?.querySelector('select,input,textarea');void 0; // CHANGE
        `); // CHANGE
        await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-garden-picker.js'), 'utf8'));
        for (const name of ['Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8')); // CHANGE
        await run('TrellisInventories.openExchange({seeds:true});void 0;'); await waitFor("!!field('Community')", 'community control'); // CHANGE
        await run("field('Community').value='community';field('Community').dispatchEvent(new Event('change'));void 0;"); await waitFor("!!button('Offer: Basil · 12 seeds · North district')", 'public listing'); // CHANGE
        await run("button('Offer: Basil · 12 seeds · North district').click();button('Request seeds').click();void 0;"); await waitFor("!!field('Receiving garden')", 'private request'); // CHANGE
        await run("field('Receiving garden').value='0';field('Receiving garden').dispatchEvent(new Event('change'));window.quantity=field('Receiving garden').closest('form').querySelector('input[type=number]');quantity.focus();quantity.select();void 0;"); // CHANGE
        await win.webContents.insertText('7'); await run("quantity.dispatchEvent(new Event('input'));button('Send request').click();void 0;"); // CHANGE
        await waitFor('commands.length===1&&lookups.length===1', 'request exact lookup'); // CHANGE
        assert.equal(await run('document.activeElement===quantity'), true); assert.equal(await run('quantity.value'), '7'); assert.equal(await run("commands[0].data.offers[0].seeds"), 7); // CHANGE
        assert.ok(await run("localStorage.getItem('trellis-exchange-seed-request-v1:alice')")); assert.equal(await run("button('Send request').disabled"), true); // CHANGE
        await run("outcome='unknown';button('Check request status').click();void 0;"); await waitFor("!button('Retry request').disabled", 'unchanged retry'); // CHANGE
        await run("button('Retry request').click();void 0;"); await waitFor('commands.length===2&&lookups.length===3', 'retried exact request'); // CHANGE
        assert.deepEqual(await run('commands[1]'), await run('commands[0]')); // CHANGE
        await run("button('Close request form').click();outcome='pending';button('Open seed agreement · Kitchen garden').click();void 0;"); await waitFor("!!button('I handed over 5 seeds')", 'whole-line action'); // CHANGE
        await run("window.message=field('Private message · Kitchen garden');message.value='Keep my pickup draft';message.focus();button('I handed over 5 seeds').click();void 0;"); // CHANGE
        await waitFor('commands.length===3&&lookups.length===4', 'handover exact lookup'); assert.equal(await run('commands[2].kind'), 'trade.handover'); // CHANGE
        assert.ok(await run("localStorage.getItem('trellis-exchange-private-pending-v1:alice:trade:trade')")); assert.equal(await run('document.activeElement===message'), true); assert.equal(await run('message.value'), 'Keep my pickup draft'); // CHANGE
        assert.equal(await run("button('Retry exact trade action').disabled"), true); assert.equal(await run("button('I handed over 5 seeds').disabled"), true); assert.equal(await run("document.getElementById('underlying').value"), 'Unsaved annual plan'); // CHANGE
        await run("message.closest('article').scrollIntoView({block:'center'});void 0;"); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
        fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'pending-trading.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
        // Exercise Activity with the production renderer and a fixture inbox. // NEW
        await run(String.raw`
            button('Close').click();localStorage.clear();window.readWrites=[]; // NEW
            const priorStatus=trellisExchange.status, priorList=trellisExchange.list; // NEW
            trellisExchange.status=async input=>{const result=await priorStatus(input);return {...result,workflows:{...result.workflows,activity:true}};}; // NEW
            trellisExchange.inbox=async()=>({unread:1,complete:false,next:null,rows:[{id:'trade',type:'trade',garden:'Kitchen garden',status:'Confirm handover of the agreed seed line.',unread:1,action:'trade.handover',line:0}]}); // NEW
            trellisExchange.list=async input=>{const result=await priorList(input);return input?.agreementId?{...result,activity:{status:'Confirm handover of the agreed seed line.',through:'signed-cutoff',unread:1}}:result;}; // NEW
            trellisExchange.notifications=async input=>({desktop:input?.desktop===true}); // NEW
            trellisExchange.ackActivity=async input=>{readWrites.push(input);return {state:'accepted'};}; // NEW
            TrellisInventories.openExchange({activity:true});void 0; // NEW
        `); // NEW
        await waitFor("!!button('Seed agreement · Kitchen garden')&&!!field('Community')", 'Activity row and workflow'); // NEW
        await run("button('Seed agreement · Kitchen garden').click();void 0;"); // NEW
        await waitFor("readWrites.length===1&&document.activeElement===button('I handed over 5 seeds')", 'read acknowledgment and exact action focus'); // NEW
        assert.equal(await run('readWrites[0].through'), 'signed-cutoff'); // NEW
        await run("window.message=field('Private message · Kitchen garden');message.value='Activity session draft';message.dispatchEvent(new Event('input'));button('Close').click();TrellisInventories.openExchange({activity:true});void 0;"); // NEW
        await waitFor("!!button('Seed agreement · Kitchen garden')&&!!field('Community')", 'reopened Activity'); // NEW
        await run("button('Seed agreement · Kitchen garden').click();void 0;"); // NEW
        await waitFor("field('Private message · Kitchen garden')?.value==='Activity session draft'&&readWrites.length===2", 'restored unsent private draft'); // NEW
        console.log('EXCHANGE_TRADING_RESULT:' + JSON.stringify({ profile, screenshot: path.join(output, 'pending-trading.png'), serviceFixtures: true, requests: 2, handovers: 1 })); win.destroy(); app.exit(0); // CHANGE
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // CHANGE
}); // CHANGE
