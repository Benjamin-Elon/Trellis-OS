/** Hidden Chromium renders the production Member hub controller/CSS, with isolated fixture services. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), output = path.join(project, '.test-artifacts/member-hub-ui'); // NEW
const profile = path.join(app.getPath('temp'), 'trellis-member-hub-ui-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: false } }), run = code => win.webContents.executeJavaScript(code);
    async function settle() { await run('new Promise(resolve=>setTimeout(resolve,50))'); }
    async function capture(name) { // CHANGE: a hidden viewport resize requests a fresh compositor frame without showing a window.
        const [width, height] = win.getSize(); win.setSize(width + 1, height);
        await new Promise(resolve => setTimeout(resolve, 120)); win.setSize(width, height);
        await new Promise(resolve => setTimeout(resolve, 120));
        const frame = await win.webContents.capturePage({}, { stayHidden: true, stayAwake: true });
        fs.writeFileSync(path.join(output, name + '.png'), frame.toPNG());
    } // CHANGE
    try {
        fs.mkdirSync(output, { recursive: true }); const html = path.join(profile, 'fixture.html');
        fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f6f2ea;color:#253c2d;font:14px Arial}header{padding:12px;border-bottom:1px solid #d3dac8}#account{float:right}.beds{display:grid;grid-template-columns:repeat(3,220px);gap:50px;padding:100px 60px}.beds div{height:160px;border:2px solid #82906c;background:#e9dfc9;display:grid;place-items:center}#editor{margin:20px 60px}</style><header>Trellis OS · Willow Garden <button id="account">Alex Morgan</button></header><div class="beds"><div>Tomatoes</div><div>Peppers</div><div>Cucumbers</div><div>Lettuce</div><div>Carrots</div><div>Beans</div></div><textarea id="editor">Unsaved garden draft</textarea>');
        await win.loadFile(html); await win.webContents.insertCSS(fs.readFileSync(path.join(webapp, 'styles/trellis-member-hub.css'), 'utf8'));
        await run(`window.calls=[];window.group={key:'willow',kind:'project',id:'garden',name:'Willow Garden',count:3,canSend:true,canManageAccess:true};window.items=[{id:'shared',kind:'conversation',groupKey:'willow',label:'Shared conversation',participants:null,unread:true},{id:'private',kind:'conversation',groupKey:'willow',label:'Maya Chen',participants:['alex','maya'],unread:false},{id:'request',kind:'access',groupKey:'willow',label:'Access request',detail:'Sam requested Gardener access',needsAction:true,route:{diagramId:'garden'}},{id:'proposal',kind:'reference',groupKey:'willow',label:'Reference proposal',detail:'Planting defaults need review',needsAction:true,route:{diagramId:'garden'}}];window.identity={identityId:'alex',username:'Alex Morgan',generation:1};window.trellisIdentity={getSession:async()=>identity,onLocked(fn){window.lock=fn},onStatus(fn){window.identityStatus=fn},lock:async()=>lock()};window.trellisMemberHub={summary:async()=>({identityId:'alex',groups:[group,{key:'northside',kind:'community',name:'Northside Growers',count:2}],count:5,complete:true,canManageAccess:true}),inbox:async()=>({identityId:'alex',groups:[group,{key:'northside',kind:'community',name:'Northside Growers',count:2}],rows:items,count:5,complete:true}),conversation:async input=>({identityId:'alex',groupKey:'willow',groupName:'Willow Garden',conversationId:input.conversationId,label:input.conversationId==='private'?'Maya Chen':'Shared conversation',participants:input.conversationId==='private'?['alex','maya']:null,version:2,readThrough:2,canSend:true,messages:[{id:'one',ordinal:1,author:'maya',authorName:'Maya Chen',text:'Shall we harvest the tomatoes on Saturday?',acceptedAt:Date.now()-180000,editUntil:Date.now()+120000},{id:'two',ordinal:2,author:'alex',authorName:'Alex Morgan',text:'Yes, I can be there at 9.',acceptedAt:Date.now()-120000,editUntil:Date.now()+180000,version:2}],outbox:[],next:null}),notificationPreferences:async()=>({desktop:false}),markRead:async args=>calls.push(args),onStatus(fn){window.nativeStatus=fn},onOpen(){},setMuted:async()=>({muted:true})};window.ui={getCurrentFile:()=>null};void 0;`);
        await run(`Object.assign(trellisMemberHub,{beginEdit:async args=>({state:'accepted',sessionId:args.operationId,remainingMs:180000,expiresAt:Date.now()+30000}),renewEdit:async()=>({state:'accepted',expiresAt:Date.now()+30000}),endEdit:async()=>({state:'accepted'})});void 0;`); // CHANGE
        await run('window.Draw={loadPlugin(){}};void 0;'); await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // CHANGE: production semantic styles participate in layout and palette checks.
        await run(fs.readFileSync(path.join(webapp, 'js/trellis-member-hub.js'), 'utf8')); await run("window.hub=TrellisMemberHub.install(ui);hub.bind(document.getElementById('account'));void 0;"); await settle();
        await run("hub.open({anchor:document.getElementById('account')});"); await capture('account');
        await run("hub.open({view:'inbox',groupKey:'willow'});"); await capture('inbox');
        await run("hub.open({view:'conversation',groupKey:'willow',conversationId:'private',participants:['alex','maya']});");
        await run("const input=document.querySelector('.trellis-member-composer textarea');input.value='I’ll bring the harvest crates.';input.dispatchEvent(new Event('input'));void 0;"); await capture('compact');
        assert.equal(await run("document.querySelector('.trellis-member-history').clientHeight>150"), true);
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Expand')).click();void 0;"); await settle(); await capture('expanded');
        assert.equal(await run("Math.round(document.querySelector('.trellis-member-hub').getBoundingClientRect().width)===innerWidth"), true);
        assert.equal(await run("document.querySelector('.trellis-member-composer textarea').value"), 'I’ll bring the harvest crates.');
        for (const night of [false, true]) { // CHANGE: local CSS must not override semantic colors in either palette.
            await run(`Trellis.ui.dialogTheme.setNightMode(${night});for(const button of document.querySelectorAll('.trellis-member-hub button'))button.style.transition='none';void 0;`); // CHANGE
            const colors = await run(`(()=>{const buttons=[...document.querySelectorAll('.trellis-member-hub button')];return {complete:buttons.every(button=>button.classList.contains('trellis-button')&&button.dataset.trellisButtonVariant),send:getComputedStyle(buttons.find(button=>button.textContent==='Send')).color,delete:getComputedStyle(buttons.find(button=>button.textContent==='Delete')).backgroundColor,close:getComputedStyle(document.querySelector('.trellis-member-close')).color};})()`); // CHANGE
            assert.equal(colors.complete, true); assert.equal(colors.send, night ? 'rgb(134, 239, 172)' : 'rgb(22, 101, 52)'); assert.equal(colors.delete, 'rgb(185, 28, 28)'); assert.equal(colors.close, night ? 'rgb(252, 165, 165)' : 'rgb(185, 28, 28)'); // CHANGE
            if (night) await capture('expanded-midnight'); // CHANGE
        } // CHANGE
        await run('Trellis.ui.dialogTheme.setNightMode(false);void 0;'); // CHANGE
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Compact')).click();void 0;"); await settle(); // CHANGE
        await run("document.querySelector('.trellis-member-edit-button').click();void 0;"); await settle(); await capture('compact-inline'); // CHANGE
        assert.equal(await run("document.querySelector('.trellis-member-inline-editor').closest('article').dataset.messageId"), 'two'); // CHANGE
        assert.equal(await run("[...document.querySelector('.trellis-member-inline-editor').querySelectorAll('button')].map(button=>button.textContent).join(',')"), 'Save edit,Cancel edit'); // CHANGE
        assert.equal(await run("document.querySelector('.trellis-member-composer textarea').value"), 'I’ll bring the harvest crates.'); // CHANGE
        await run("document.querySelector('.trellis-member-inline-editor textarea').value='Long edit line with wrapping. '.repeat(100);document.querySelector('.trellis-member-inline-editor textarea').dispatchEvent(new Event('input'));void 0;"); // CHANGE
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Expand')).click();void 0;"); await settle(); await capture('expanded-inline'); // CHANGE
        win.setSize(640, 850); await settle(); await capture('narrow-inline'); // CHANGE
        assert.equal(await run("(()=>{const input=document.querySelector('.trellis-member-inline-editor textarea'),row=input.closest('article');return input.getBoundingClientRect().width<=row.getBoundingClientRect().width+1&&input.clientHeight<=180&&input.scrollHeight>input.clientHeight;})()"), true); // CHANGE
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Compact')).click();void 0;"); await settle(); await capture('narrow-compact-inline'); // CHANGE
        assert.equal(await run("document.querySelector('.trellis-member-inline-editor textarea').value.startsWith('Long edit')"), true); // CHANGE
        await run("[...document.querySelectorAll('.trellis-member-inline-editor button')].find(button=>button.textContent==='Cancel edit').click();void 0;"); await settle(); // CHANGE
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Expand')).click();void 0;"); await settle(); await capture('narrow'); // CHANGE
        assert.equal(await run("document.querySelector('.trellis-member-hub').scrollWidth<=innerWidth+1"), true);
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Compact')).click();void 0;"); await settle();
        assert.equal(await run("document.querySelector('.trellis-member-composer textarea').value"), 'I’ll bring the harvest crates.');
        assert.equal(await run("document.getElementById('editor').value"), 'Unsaved garden draft');
        console.log('MEMBER_HUB_UI_RESULT:' + JSON.stringify({ output, screenshots: 10, hidden: true, fixtureServices: true })); win.destroy(); app.exit(0);
    } catch (error) { console.error(error.stack || error); console.error(await run('document.body.innerText').catch(() => '')); win.destroy(); app.exit(1); }
}); // NEW
