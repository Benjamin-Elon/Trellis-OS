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
    /** Exercise both real combined-menu hosts with fixture services and production styling. */ // CHANGE
    async function verifyCombinedMenus() { // CHANGE
        /** Native focus and key delivery may finish after the injected input call returns. */ // CHANGE
        async function until(expression, label) { const deadline = Date.now() + 3000; while (!await run(expression)) { if (Date.now() >= deadline) throw Error('Timed out: ' + label); await new Promise(resolve => setTimeout(resolve, 25)); } } // CHANGE
        await win.webContents.insertCSS(fs.readFileSync(path.join(webapp, 'styles/trellis-splash.css'), 'utf8')); // CHANGE
        await run(`hub.hide();Trellis.ui.dialogTheme.setNightMode(false);document.querySelectorAll('body>header,.beds,#editor').forEach(node=>node.remove()); // CHANGE
            window.trellisGardenLibrary={list:async()=>({gardens:[]}),listLocal:async()=>({gardens:[],folder:'/fixture'}),cities:async()=>({cities:[]}),getReferenceCity:async()=>({city:null})}; // CHANGE
            trellisIdentity.list=async()=>({identities:[{id:'alex',username:identity.username}],session:identity}); // CHANGE
            Object.assign(ui,{showSplash(){},actions:{get(){return null},addAction(){return {}}},showDialog(panel){const container=document.createElement('div');container.className='geDialog';container.style.cssText='position:fixed;inset:12px;margin:auto;max-width:calc(100vw - 24px);overflow:hidden;background:#f6f2ea';container.append(panel);document.body.append(container);ui.dialog={container}},hideDialog(){ui.dialog?.container.remove();ui.dialog=null},handleError(error){throw error}}); // CHANGE
            window.mxResources={get:key=>key}; // CHANGE
            const splash=document.createElement('section');splash.id='combined-splash';splash.className='trellis-splash-root';splash.style.cssText='box-sizing:border-box;width:min(760px,calc(100% - 24px));height:calc(100vh - 24px);margin:12px auto;padding:24px;overflow:auto;background:#f6f2ea;border:1px solid #d7cbba;border-radius:12px'; // CHANGE
            splash.innerHTML='<h1>TrellisOS</h1><div class="trellis-splash-center"><div class="trellis-saved-license-card">License — isolated layout fixture</div></div><div class="trellis-splash-actions"><button>Create New Garden</button><button>Open Existing Garden</button><button>Explore and Support Trellis</button></div>';document.body.append(splash);void 0;`); // CHANGE
        await run(fs.readFileSync(path.join(webapp, 'js/trellis-popup.js'), 'utf8')); // NEW: standalone library controls use the production popup dependency.
        await run(fs.readFileSync(path.join(webapp, 'js/trellis-garden-home.js'), 'utf8')); // CHANGE
        await run("TrellisGardenHome.attachSplash({container:document.getElementById('combined-splash'),isTrellisLicenseWizardComplete:()=>true},ui);void 0;"); await settle(); // CHANGE
        for (const surface of ['splash', 'library']) { // CHANGE
            if (surface === 'library') await run("document.getElementById('combined-splash').hidden=true;TrellisGardenHome.showProjects(ui);void 0;"); // CHANGE
            await settle(); // CHANGE
            await run(`window.combinedHost=${surface === 'splash' ? "document.querySelector('.trellis-splash-account-host')" : 'ui.__trellisGardenHome.accountHost'};window.combinedTrigger=combinedHost.querySelector('summary');window.combinedAccount=combinedHost.querySelector('details');window.combinedFind=label=>[...combinedHost.querySelectorAll('button')].find(button=>(button.querySelector('.trellis-member-action-label')?.textContent||button.firstChild?.nodeValue)===label);void 0;`); // CHANGE
            await run("combinedAccount.open=false;window.originalSummary=trellisMemberHub.summary;trellisMemberHub.summary=async()=>({...await originalSummary(),count:0,complete:false});hub.refresh();"); // CHANGE
            await until("!combinedTrigger.querySelector('.trellis-member-badge')&&!combinedFind('Messages').querySelector('.trellis-member-badge')&&combinedHost.querySelector('.trellis-member-source-status').textContent.includes('Some sources')", surface + ' incomplete zero has no badges'); // CHANGE
            await run('combinedAccount.open=true;void 0;'); await settle(); // CHANGE
            assert.equal(await run("combinedFind('Messages').nextElementSibling.matches('.trellis-member-source-status:not([hidden])')"), true, surface + ' source status directly below Messages'); // CHANGE
            assert.equal(await run("[...combinedHost.querySelectorAll('.trellis-member-action-icon')].every(icon=>icon.getAttribute('aria-hidden')==='true'&&icon.getAttribute('focusable')==='false')"), true, surface + ' decorative icons'); // CHANGE
            win.setContentSize(360, 640); win.webContents.setZoomFactor(1); await run("window.dispatchEvent(new Event('resize'));void 0;"); await settle(); // CHANGE
            const sourceBounds = await run("(()=>{const row=combinedHost.querySelector('.trellis-member-source-status'),text=row.firstElementChild.getBoundingClientRect(),retry=row.lastElementChild.getBoundingClientRect(),bounds=row.getBoundingClientRect();return {left:bounds.left,right:bounds.right,width:innerWidth,overlap:text.right>retry.left,overflow:row.scrollWidth>row.clientWidth};})()"); // CHANGE
            assert.ok(sourceBounds.left >= 0 && sourceBounds.right <= sourceBounds.width + 1 && !sourceBounds.overlap && !sourceBounds.overflow, JSON.stringify(sourceBounds)); await capture('source-incomplete-' + surface); // CHANGE
            await run("trellisMemberHub.refresh=()=>new Promise(resolve=>{window.finishSourceRetry=resolve});window.sourceRetry=combinedHost.querySelector('.trellis-member-source-retry');sourceRetry.focus();sourceRetry.click();void 0;"); // CHANGE
            await until("sourceRetry.disabled&&combinedHost.querySelector('.trellis-member-source-status').textContent.includes('Checking for new activity')", surface + ' foreground Retry'); await capture('source-checking-' + surface); // CHANGE
            await run("trellisMemberHub.summary=async()=>({...await originalSummary(),count:0,complete:true});finishSourceRetry();void 0;"); // CHANGE
            await until("combinedHost.querySelector('.trellis-member-source-status').hidden&&!combinedTrigger.querySelector('.trellis-member-badge')&&!combinedFind('Messages').querySelector('.trellis-member-badge')", surface + ' recovered source hides status'); // CHANGE
            assert.equal(await run("document.activeElement===combinedFind('Messages')"), true, surface + ' recovered Retry focus'); // CHANGE
            await run("combinedAccount.open=false;trellisMemberHub.summary=originalSummary;hub.refresh();"); // CHANGE
            for (const [width, height, zoom] of [[1440, 900, 1], [360, 640, 1], [1280, 720, 1.25]]) { // CHANGE
                win.setContentSize(width, height); win.webContents.setZoomFactor(zoom); // CHANGE
                await run("combinedAccount.open=false;combinedTrigger.focus();void 0;"); await settle(); // CHANGE
                win.webContents.focus(); await until('document.hasFocus()&&document.activeElement===combinedTrigger', surface + ' native trigger focus'); // CHANGE
                win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); await until('combinedAccount.open', surface + ' keyboard activation at ' + width + '/' + zoom); // CHANGE: native Enter activation includes the Windows character event.
                assert.equal(await run('combinedAccount.open'), true, surface + ' keyboard activation: ' + await run('document.activeElement.outerHTML')); // CHANGE
                await run("combinedHost.querySelector('.trellis-account-name').textContent='A_very_long_Trellis_username_for_responsive_member_hub_controls';window.dispatchEvent(new Event('resize'));void 0;"); // CHANGE
                const bounds = await run("(()=>{const trigger=combinedTrigger.getBoundingClientRect(),panel=combinedHost.querySelector('.trellis-account-panel').getBoundingClientRect();return {left:panel.left,right:panel.right,top:panel.top,bottom:panel.bottom,triggerLeft:trigger.left,triggerRight:trigger.right,width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,badge:combinedTrigger.querySelector('.trellis-member-badge')?.textContent,manage:!!combinedFind('Manage access')};})()"); // CHANGE
                assert.ok(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= bounds.width + 1 && bounds.bottom <= bounds.height + 1, JSON.stringify({ surface, width, bounds })); // CHANGE
                assert.ok(bounds.triggerLeft >= 0 && bounds.triggerRight <= bounds.width + 1, JSON.stringify({ surface, width, bounds })); assert.equal(bounds.badge, '5'); assert.equal(bounds.manage, true); // CHANGE
                await capture('combined-' + surface + '-' + width + '-' + zoom); // CHANGE
                await run("combinedFind('Messages').click();void 0;"); await settle(); assert.equal(await run('hub.getState().view'), 'inbox'); // CHANGE
                await run("document.querySelector('.trellis-member-back').click();void 0;"); await settle(); assert.equal(await run('combinedAccount.open'), true); // CHANGE
                await run("combinedFind('Manage access').click();void 0;"); await settle(); assert.equal(await run('hub.getState().view'), 'manage'); // CHANGE
                await run("document.querySelector('.trellis-member-back').click();combinedFind('Change password').click();combinedHost.querySelector('input').focus();void 0;"); await settle(); // CHANGE
                await run("window.sourceDraftField=combinedHost.querySelector('input');sourceDraftField.value='Preserved fixture draft';trellisMemberHub.summary=async()=>({...await originalSummary(),count:6});nativeStatus();void 0;"); // CHANGE
                await until("combinedTrigger.querySelector('.trellis-member-badge')?.textContent==='6'", surface + ' background attention while editing'); // CHANGE
                assert.equal(await run("sourceDraftField.isConnected&&document.activeElement===sourceDraftField&&sourceDraftField.value==='Preserved fixture draft'"), true, surface + ' source updates preserve the account form and focus'); // CHANGE
                await run("trellisMemberHub.summary=originalSummary;hub.refresh();"); // CHANGE
                win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); // CHANGE
                assert.equal(await run('!combinedAccount.open&&document.activeElement===combinedTrigger&&!combinedHost.querySelector("form")'), true, surface + ' Escape clears account drafts and restores focus'); // CHANGE
            } // CHANGE
        } // CHANGE
    } // CHANGE
    try {
        fs.mkdirSync(output, { recursive: true }); const html = path.join(profile, 'fixture.html');
        fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f6f2ea;color:#253c2d;font:14px Arial}header{padding:12px;border-bottom:1px solid #d3dac8}#account{float:right}.beds{display:grid;grid-template-columns:repeat(3,220px);gap:50px;padding:100px 60px}.beds div{height:160px;border:2px solid #82906c;background:#e9dfc9;display:grid;place-items:center}#editor{margin:20px 60px}</style><header>TrellisOS · Willow Garden <button id="account">Alex Morgan</button></header><div class="beds"><div>Tomatoes</div><div>Peppers</div><div>Cucumbers</div><div>Lettuce</div><div>Carrots</div><div>Beans</div></div><textarea id="editor">Unsaved garden draft</textarea>'); // CHANGE: TrellisOS branding.
        await win.loadFile(html); await win.webContents.insertCSS(fs.readFileSync(path.join(webapp, 'styles/trellis-member-hub.css'), 'utf8'));
        await run(`window.calls=[];window.group={key:'willow',kind:'project',id:'garden',name:'Willow Garden',count:3,canSend:true,canManageAccess:true};window.items=[{id:'shared',kind:'conversation',groupKey:'willow',label:'Shared conversation',participants:null,unread:true},{id:'private',kind:'conversation',groupKey:'willow',label:'Maya Chen',participants:['alex','maya'],unread:false},{id:'request',kind:'access',groupKey:'willow',label:'Access request',detail:'Sam requested Gardener access',needsAction:true,route:{diagramId:'garden'}},{id:'proposal',kind:'reference',groupKey:'willow',label:'Reference proposal',detail:'Planting defaults need review',needsAction:true,route:{diagramId:'garden'}}];window.identity={identityId:'alex',username:'Alex Morgan',generation:1};window.trellisIdentity={getSession:async()=>identity,onLocked(fn){window.lock=fn},onStatus(fn){window.identityStatus=fn},lock:async()=>lock()};window.trellisMemberHub={summary:async()=>({identityId:'alex',groups:[group,{key:'northside',kind:'community',name:'Northside Growers',count:2}],count:5,complete:true,canManageAccess:true}),inbox:async()=>({identityId:'alex',groups:[group,{key:'northside',kind:'community',name:'Northside Growers',count:2}],rows:items,count:5,complete:true,canManageAccess:true}),conversation:async input=>({identityId:'alex',groupKey:'willow',groupName:'Willow Garden',conversationId:input.conversationId,label:input.conversationId==='private'?'Maya Chen':'Shared conversation',participants:input.conversationId==='private'?['alex','maya']:null,version:2,readThrough:2,canSend:true,messages:[{id:'one',ordinal:1,author:'maya',authorName:'Maya Chen',text:'Shall we harvest the tomatoes on Saturday?',acceptedAt:Date.now()-180000,editUntil:Date.now()+120000},{id:'two',ordinal:2,author:'alex',authorName:'Alex Morgan',text:'Yes, I can be there at 9.',acceptedAt:Date.now()-120000,editUntil:Date.now()+180000,version:2}],outbox:[],next:null}),notificationPreferences:async()=>({desktop:false}),markRead:async args=>calls.push(args),onStatus(fn){window.nativeStatus=fn},onOpen(){},setMuted:async()=>({muted:true})};window.ui={getCurrentFile:()=>null};void 0;`); // CHANGE: inbox summaries carry production permission metadata.
        await run(`Object.assign(trellisMemberHub,{beginEdit:async args=>({state:'accepted',sessionId:args.operationId,remainingMs:180000,expiresAt:Date.now()+30000}),renewEdit:async()=>({state:'accepted',expiresAt:Date.now()+30000}),endEdit:async()=>({state:'accepted'})});void 0;`); // CHANGE
        await run('window.Draw={loadPlugin(){}};void 0;'); await run((fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'))); // CHANGE: production semantic styles participate in layout and palette checks.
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
        await run("[...document.querySelectorAll('.trellis-member-inline-editor button')].find(button=>button.textContent==='Cancel edit').click();[...document.querySelectorAll('.trellis-member-exit-prompt button')].find(button=>button.textContent==='Discard').click();void 0;"); await settle(); // CHANGE
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Expand')).click();void 0;"); await settle(); await capture('narrow'); // CHANGE
        assert.equal(await run("document.querySelector('.trellis-member-hub').scrollWidth<=innerWidth+1"), true);
        await run("[...document.querySelectorAll('.trellis-member-hub button')].find(button=>button.textContent.includes('Compact')).click();void 0;"); await settle();
        assert.equal(await run("document.querySelector('.trellis-member-composer textarea').value"), 'I’ll bring the harvest crates.');
        assert.equal(await run("document.getElementById('editor').value"), 'Unsaved garden draft');
        // Use real Chromium input to verify pointerdown/click ordering and inert form containment. // CHANGE
        win.setSize(1440, 1000); await settle(); await run("window.outsideActions=0;document.getElementById('editor').addEventListener('click',()=>outsideActions++);document.querySelector('.trellis-member-composer textarea').focus();void 0;"); // CHANGE
        const point = await run("(()=>{const rect=document.getElementById('editor').getBoundingClientRect();return {x:Math.round(rect.left+10),y:Math.round(rect.top+10)}})()"); // CHANGE
        async function outsideGesture() { win.webContents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1 }); await settle(); } // CHANGE
        await outsideGesture(); assert.equal(await run('outsideActions'), 0); assert.equal(await run("document.activeElement.textContent"), 'Continue editing'); assert.equal(await run("document.querySelector('.trellis-member-body').inert"), true); await capture('exit-draft-prompt'); // CHANGE
        for (const night of [false, true]) { // CHANGE
            await run(`Trellis.ui.dialogTheme.setNightMode(${night});void 0`); win.setSize(360, 640); await settle(); // CHANGE
            assert.equal(await run("(()=>{const prompt=document.querySelector('.trellis-member-exit-prompt'),panel=document.querySelector('.trellis-member-hub'),bounds=prompt.getBoundingClientRect();return prompt.scrollWidth<=prompt.clientWidth+1&&bounds.left>=0&&bounds.right<=innerWidth&&getComputedStyle(prompt).color===getComputedStyle(panel).color})()"), true); await capture(night ? 'exit-draft-narrow-night' : 'exit-draft-narrow'); // CHANGE
        } // CHANGE
        await run('Trellis.ui.dialogTheme.setNightMode(false);void 0'); win.setSize(1440, 1000); await settle(); // CHANGE
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await settle(); assert.equal(await run("document.activeElement.matches('.trellis-member-composer textarea')"), true); // CHANGE
        await outsideGesture(); await run("[...document.querySelectorAll('.trellis-member-exit-prompt button')].find(button=>button.textContent==='Keep draft').click();void 0;"); await settle(); assert.equal(await run('hub.getState().visible'), false); // CHANGE
        await run("hub.open({view:'conversation',groupKey:'willow',conversationId:'private',participants:['alex','maya']})"); await outsideGesture(); assert.equal(await run('hub.getState().visible'), false); assert.equal(await run('outsideActions'), 1); assert.equal(await run("document.activeElement.id"), 'editor'); // CHANGE
        await verifyCombinedMenus(); // CHANGE
        console.log('MEMBER_HUB_UI_RESULT:' + JSON.stringify({ output, screenshots: 19, combinedHosts: ['splash', 'library'], hidden: true, fixtureServices: true })); win.destroy(); app.exit(0); // CHANGE
    } catch (error) { console.error(error.stack || error); console.error(await run('document.body.innerText').catch(() => '')); win.destroy(); app.exit(1); }
}); // NEW

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
