const { fullImage } = require('./project-images.cjs'); // NEW: supply a required cover in the isolated creation fixture.
/** Verify the loading card in production Chromium and IPC using only the disposable smoke profile. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
module.exports = async function gardenLoading({ window, until, profile, output }) { // NEW
    const run = source => window.webContents.executeJavaScript(source, true); // NEW
    const wait = (source, label) => until(() => run(source), label, 20000); // NEW
    const filename = path.join(profile, 'Loading garden.drawio'); // NEW
    fs.writeFileSync(filename, '<mxfile><diagram id="one" name="First"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram><diagram id="two" name="Second"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // NEW
    await run(`window.loadingOriginalRead=smokeUi.readGraphFile;smokeUi.readGraphFile=function(...args){window.releaseLoadingRead=()=>loadingOriginalRead.apply(this,args);};window.loadingResult=null;TrellisGardenHome.openPath(smokeUi,${JSON.stringify(filename)}).then(value=>loadingResult=value,error=>loadingResult=String(error));void 0;`); // NEW
    await wait(`document.querySelector('[data-open-stage=read][data-state=active]')&&!!window.releaseLoadingRead`, 'loading card reading stage'); // NEW
    assert.equal(await run(`document.querySelector('.trellis-garden-loading').contains(document.activeElement)`), true); // NEW
    assert.equal(await run(`document.querySelector('.trellis-garden-loading progress').hasAttribute('value')`), false); // NEW
    fs.writeFileSync(path.join(output, 'garden-loading-reading.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    window.webContents.focus(); window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // NEW
    assert.equal(await run(`document.querySelector('.trellis-garden-loading').contains(document.activeElement)`), true); // NEW
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // NEW
    await wait(`loadingResult===false&&!document.querySelector('.trellis-garden-loading')`, 'keyboard cancellation'); // NEW
    await run(`releaseLoadingRead();smokeUi.readGraphFile=loadingOriginalRead;void 0;`); // NEW
    await new Promise(resolve => setTimeout(resolve, 250)); assert.equal(await run(`smokeUi.getCurrentFile()===null`), true); // NEW
    const recovery = path.join(profile, '.$Loading garden.drawio.dtmp'); fs.copyFileSync(filename, recovery); // NEW
    await run(`window.loadingSamples=[];window.loadingObserver=new MutationObserver(()=>{const bar=document.querySelector('.trellis-garden-loading progress');if(bar)loadingSamples.push({stage:document.querySelector('[data-open-stage][data-state=active]')?.dataset.openStage,value:bar.getAttribute('value'),max:bar.max});});loadingObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['value','max','data-state']});window.loadingResult=null;TrellisGardenHome.openPath(smokeUi,${JSON.stringify(filename)},{garden:false}).then(value=>loadingResult=value,error=>loadingResult=String(error));void 0;`); // CHANGE: ordinary documents retain draft choice; managed-garden opening below keeps its normal policy.
    await wait(`!!smokeUi.dialog?.container.textContent.includes(mxResources.get('unsavedChanges'))`, 'native recovery prompt before replacement'); // NEW
    assert.equal(await run(`document.querySelector('.trellis-garden-loading').hidden&&smokeUi.getCurrentFile()===null`), true); // NEW
    await run(`[...smokeUi.dialog.container.querySelectorAll('button')].find(button=>button.textContent===mxResources.get('ignore')).click();void 0;`); // NEW
    await wait(`loadingResult!==null`, 'multi-page garden completes loading'); // NEW
    assert.equal(await run('loadingResult'), true); assert.equal(await run('smokeUi.pages.length'), 2); // NEW
    assert.equal(await run(`loadingSamples.some(sample=>sample.stage==='validate'&&sample.max===2&&sample.value!==null)`), true); // NEW
    assert.equal(await run(`!document.querySelector('.trellis-garden-loading')&&!smokeUi.__trellisGardenOpening`), true); // NEW
    assert.equal(fs.existsSync(recovery), true); fs.unlinkSync(recovery); // NEW: Ignore leaves the disposable recovery data intact.
    assert.equal(await run('smokeUi.currentPage===smokeUi.pages[0]'), true); // NEW
    await run('smokeUi.editor.graph.__trellisQuickstart?.close();smokeUi.selectPage(smokeUi.pages[1]);void 0'); // NEW
    await wait(`document.querySelector('.trellis-workspace-return')?.getBoundingClientRect().width>0`, 'drawing page workspace shortcut'); // NEW
    assert.equal(await run(`document.querySelector('.trellis-workspace-return').textContent`), 'Go to First'); // NEW
    assert.equal(await run(`document.querySelector('.trellis-garden-dashboard-create-garden').getBoundingClientRect().width`), 0); // NEW
    await run(`document.querySelector('.trellis-workspace-return').click();void 0`); // NEW
    await wait(`smokeUi.currentPage===smokeUi.pages[0]&&document.querySelector('.trellis-garden-dashboard-create-garden')?.getBoundingClientRect().width>0`, 'restore first page creation controls'); // NEW
    await run(`loadingObserver.disconnect();smokeUi.editor.graph.__trellisQuickstart?.close();Promise.resolve(smokeUi.fileLoaded(null,true)).then(()=>true)`); // CHANGE: retire the disposable ordinary document before starting the independent managed-garden phase.
    assert.equal(await run(`smokeUi.getCurrentFile()===null`), true); // CHANGE: incidental ordinary-document edits must not leave a discard prompt blocking the next opening.
    const session = await run('trellisIdentity.getSession()'); assert.ok(session?.identityId); // CHANGE: reuse the shared host's real licensed session.
    // CHANGE: the real IPC session above establishes identity; an unopened library has no hydrated account panel.
    const project = await run(`trellisGardenLibrary.create({fullImage:${JSON.stringify(fullImage)},name:'Managed loading garden'})`); // NEW
    await run(`window.loadingCards=new Set();window.downloadSeen=false;window.downloadObserver=new MutationObserver(()=>{const card=document.querySelector('.trellis-garden-loading');if(card){loadingCards.add(card);if(card.querySelector('[data-open-stage=download][data-state=active]'))downloadSeen=true;}});downloadObserver.observe(document.body,{subtree:true,childList:true});window.loadingResult=null;TrellisGardenHome.openPath(smokeUi,null,{download:${JSON.stringify(project.entry.diagramId)}}).then(value=>loadingResult=value,error=>loadingResult=String(error));void 0;`); // NEW
    await until(() => run(`loadingResult!==null || !!smokeUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-save]')`), 'required starter settings after loading'); // CHANGE: native settings preparation uses the host's existing production-readiness bound, within its unchanged overall work deadline.
    assert.equal(await run(`!document.querySelector('.trellis-garden-loading')&&!smokeUi.__trellisGardenOpening`), true); // CHANGE
    assert.equal(await run('loadingResult'),null);
    await run(`(()=>{const form=smokeUi.dialog.container,search=form.querySelector('.trellis-city-popup input');smokeUi.dialog.container.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();form.querySelector('[data-setup-next]').click();form.querySelector('[data-setup-next]').click();if(form.querySelector('[data-trellis-quickstart=settings-save]').hidden)throw Error(form.innerText);form.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // CHANGE: display units now use their immediate personal control and are not required for the first save.
    await until(() => run(`loadingResult!==null`), 'managed garden access and starter readiness'); // CHANGE: native saving and access verification are production work, not a short keyboard-feedback check.
    assert.equal(await run('loadingResult'), true); // NEW
    assert.equal(await run(`Trellis.users.isLoggedIn()&&!document.querySelector('.trellis-garden-loading')`), true); // NEW
    assert.equal(await run(`Object.values(smokeUi.editor.graph.model.cells).filter(cell=>cell.getAttribute?.('garden_module')==='1').length`), 1); // NEW
    assert.equal(await run(`downloadObserver.disconnect();downloadSeen&&loadingCards.size===2`), true); // CHANGE: opening hands off to Settings before a separate first-save cover.
    // NEW: hold the frozen preload bridge's real IPC response while reopening a verified member's saved garden.
    await run(`smokeUi.editor.graph.__trellisQuickstart?.close();Promise.resolve(smokeUi.fileLoaded(null,true)).then(()=>true)`); // NEW
    const { ipcMain: accessIpc } = require('electron'), [accessHandler] = accessIpc.listeners('rendererReq'), accessReplies = []; // NEW
    // Native status broadcasts also carry authenticated proof; hold both real IPC paths at this boundary. // CHANGE
    const identityStatuses = [], nativeSend = window.webContents.send; // CHANGE
    window.webContents.send = function(channel, ...args) { if (channel === 'trellisIdentityStatus') { identityStatuses.push(args); return; } return nativeSend.call(this, channel, ...args); }; // CHANGE
    function releaseIdentityStatuses() { window.webContents.send = nativeSend; for (const args of identityStatuses.splice(0)) nativeSend.call(window.webContents, 'trellisIdentityStatus', ...args); } // CHANGE
    assert.ok(accessHandler); const holdAccess = (event, args) => { if (args.action === 'trellisIdentity' && args.method === 'getSession') { accessReplies.push(() => accessHandler(event, args)); return; } return accessHandler(event, args); }; // NEW
    accessIpc.removeListener('rendererReq', accessHandler); accessIpc.on('rendererReq', holdAccess); // NEW
    try { // NEW
        await run(`(() => {
            const editor=smokeUi.editor, original=editor.setStatus;
            window.gardenUnavailableSeen=false;
            editor.setStatus=function(message,...args) {
                if (String(message).includes('Garden unavailable')) gardenUnavailableSeen=true;
                return original.call(this,message,...args);
            };
            window.restoreGardenStatus=()=>{ editor.setStatus=original; };
            TrellisPreferences.install(smokeUi).bucket('appearance',[],{global:true}).patch({canvasView:'Aerial'});
        })()`);
        await run(`window.accessDenialSeen=false;window.accessObserver=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&(node.matches('.trellis-users-access-unavailable')||node.querySelector('.trellis-users-access-unavailable')))accessDenialSeen=true;});accessObserver.observe(document.body,{childList:true,subtree:true});window.loadingResult=null;TrellisGardenHome.openPath(smokeUi,${JSON.stringify(project.path)}).then(value=>loadingResult=value,error=>loadingResult=String(error));void 0;`); // NEW
        await until(() => accessReplies.length > 0 && run(`!!document.querySelector('.trellis-garden-loading')&&smokeUi.getCurrentFile()!=null`), 'garden membership IPC held', 20000); // NEW
        await new Promise(resolve => setTimeout(resolve, 250)); // NEW: permit deferred startup callbacks and multiple Chromium paints.
        assert.ok(accessReplies.length > 0); // CHANGE: profile/photo observers also read the identity; Users unit tests assert exact membership-read coalescing while this native check retains the opaque loader and no-denial guarantees.
        const heldAccess = await run(`(()=>{const loader=document.querySelector('.trellis-garden-loading');return {loader:!!loader&&!loader.hidden,focus:!!loader?.contains(document.activeElement),graphEnabled:smokeUi.editor.graph.isEnabled(),user:!!Trellis.users.getCurrentUser(),accessOverlay:!!document.querySelector('.trellis-users-access-overlay'),denied:accessDenialSeen};})()`); // CHANGE: name each real membership boundary in failures.
        assert.deepEqual(heldAccess,{loader:true,focus:true,graphEnabled:false,user:false,accessOverlay:false,denied:false}); // CHANGE: the actual native access guard remains strict. // NEW
        fs.writeFileSync(path.join(output, 'garden-access-checking.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        accessIpc.removeListener('rendererReq', holdAccess); accessIpc.on('rendererReq', accessHandler); accessReplies.splice(0).forEach(reply => reply()); releaseIdentityStatuses(); // CHANGE
        try {
            await wait('loadingResult!==null', 'garden membership IPC restored');
            assert.equal(await run('loadingResult'), true);
        } catch (error) {
            const readiness = await run(`(() => {
                const users = Trellis.users, sharing = Trellis.sharing;
                return { membership: users.membershipState()?.state, loggedIn: users.isLoggedIn(),
                    actor: !!sharing.context().userId, managed: !!sharing.getInfo()?.managed,
                    status: sharing.getStatus()?.state, policy: !!smokeUi.editor.graph.__trellisSharedPolicy,
                    loader: !!document.querySelector('.trellis-garden-loading'), dialogs:smokeUi.dialogs?.length };
            })()`);
            console.error('Membership restore readiness', JSON.stringify(readiness));
            throw error;
        } // NEW
        assert.equal(await run(`Trellis.users.isLoggedIn()&&!document.querySelector('.trellis-users-access-overlay,.trellis-garden-loading')&&!accessDenialSeen`), true); // NEW
        await wait(`smokeUi.editor.graph.__trellisGeographic?.active() && document.querySelector('.trellis-map-surface canvas') &&
            document.querySelector('.trellis-garden-dashboard-picker-name')?.textContent==='Select garden…'`, 'unselected Aerial overview');
        assert.equal(await run('gardenUnavailableSeen || !!smokeUi.editor.graph.__trellisGeographic.focused()'), false);
    } finally { // NEW
        accessIpc.removeListener('rendererReq', holdAccess); if (!accessIpc.listeners('rendererReq').includes(accessHandler)) accessIpc.on('rendererReq', accessHandler); accessReplies.splice(0).forEach(reply => reply()); releaseIdentityStatuses(); // CHANGE
        await run(`window.accessObserver?.disconnect();window.restoreGardenStatus?.();void 0;`);
    } // NEW
    // NEW: create through the shipped Projects action and hold real reference preparation behind one opaque cover.
    const { ipcMain } = require('electron'), [handler] = ipcMain.listeners('rendererReq'); let releaseCreation, releaseCities, releaseTemplates, creationCalls = 0, holdCities = true, holdTemplates = true; // CHANGE
    assert.ok(handler); const intercept = (event, args) => { // CHANGE
        if (args.action === 'trellisGardenLibrary' && args.method === 'create') { creationCalls++; releaseCreation = () => handler(event, args); return; } // NEW
        if (holdCities && args.action === 'trellisReferences' && args.method === 'query' && /SELECT\s+\*\s+FROM\s+Cities\s+ORDER/i.test(args.payload?.sql || '')) { holdCities = false; releaseCities = () => handler(event, args); return; } // NEW
        if (holdTemplates && args.action === 'trellisGardenLibrary' && args.method === 'referenceTemplates') { holdTemplates = false; releaseTemplates = () => handler(event, args); return; } // NEW
        return handler(event, args); // NEW
    }; // NEW
    ipcMain.removeListener('rendererReq', handler); ipcMain.on('rendererReq', intercept); // NEW: the preload bridge is intentionally frozen; hold its real IPC boundary instead.
    try { // NEW
    await run(`window.creationOriginalInitialize=smokeUi.editor.graph.__trellisReferences.initialize;window.creationCards=new Set();window.creationObserver=new MutationObserver(()=>{const cover=document.querySelector('.trellis-garden-loading');if(cover)creationCards.add(cover)});creationObserver.observe(document.body,{childList:true,subtree:true});smokeUi.editor.graph.__trellisReferences.initialize=async function(...args){await new Promise(resolve=>{window.releaseCreationReferences=resolve});return creationOriginalInitialize.apply(this,args)};TrellisGardenHome.showProjects(smokeUi);void 0;`); // NEW
    await wait(`!![...document.querySelectorAll('button')].find(node=>node.dataset.quickstartProjectKind==='project'&&!node.disabled)`, 'new project controls'); // NEW
    await run(`smokeUi.__trellisGardenHome.projectsRoot.querySelector('summary[aria-label="Create"]').click();[...document.querySelectorAll('button')].find(node=>node.dataset.quickstartProjectKind==='project').click();document.querySelector('input[aria-label="Project name"]').value='Covered creation';const form=smokeUi.__trellisGardenHome.creationForm;form.querySelector('.trellis-avatar-control').trellisAvatarStorageKey.write(${JSON.stringify(fullImage)});form.requestSubmit();void 0;`); // NEW
    await until(() => !!releaseCreation || run(`[...document.querySelectorAll('button')].some(button=>button.textContent==='Use these details')`), 'creation profile review or storage', 20000); // CHANGE
    await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Use these details')?.click();void 0;`); // CHANGE: preserve the production privacy confirmation before storage begins.
    await until(() => !!releaseCreation && run(`!!document.querySelector('.trellis-garden-loading-starter')`), 'creation before storage completes', 20000); // CHANGE
    assert.equal(await run(`getComputedStyle(document.querySelector('.trellis-garden-loading-starter')).backgroundColor`), 'rgb(255, 253, 246)'); // NEW
    assert.equal(await run(`document.querySelector('.trellis-garden-loading h2').textContent`), 'Creating garden project…'); // NEW
    assert.equal(await run(`getComputedStyle(document.querySelector('.trellis-garden-loading button')).display`), 'none'); // NEW: the shared button theme must not override the hidden attribute.
    await releaseCreation(); await wait(`!!window.releaseCreationReferences`, 'starter reference preparation'); // CHANGE
    assert.equal(await run(`creationCards.size===1&&!!document.querySelector('.trellis-garden-loading-starter')&&!document.querySelector('[data-trellis-quickstart=settings-name]')`), true); // NEW
    fs.writeFileSync(path.join(output, 'garden-creation-preparing.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await run(`smokeUi.editor.graph.__trellisReferences.initialize=creationOriginalInitialize;releaseCreationReferences();void 0;`); // CHANGE
    await until(() => !!releaseCities, 'starter city loading', 20000); // NEW
    assert.equal(await run(`!!document.querySelector('.trellis-garden-loading-starter')&&!document.querySelector('[data-trellis-quickstart=settings-name]')`), true); await releaseCities(); // NEW
    await until(() => !!releaseTemplates, 'starter template loading', 20000); // NEW
    assert.equal(await run(`!!document.querySelector('.trellis-garden-loading-starter')&&!document.querySelector('[data-trellis-quickstart=settings-name]')`), true); await releaseTemplates(); // NEW
    await wait(`!!document.querySelector('[data-trellis-quickstart=settings-name]')&&!document.querySelector('.trellis-garden-loading')`, 'creation settings handoff'); // NEW
    await wait(`(()=>{const panel=smokeUi.dialog.container.querySelector('[data-setup-panel=project]:not([hidden])');return panel?.querySelector('[aria-label="Project address"]')===document.activeElement&&!document.activeElement.closest('[inert]')&&!smokeUi.__trellisGardenOpening;})()`, 'creation settings initial focus'); assert.equal(creationCalls, 1);
    const footerTop = await run("Math.round(document.querySelector('.trellis-setup .trellis-settings-footer').getBoundingClientRect().top)");
    fs.writeFileSync(path.join(output, 'setup-location.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    await run(`(()=>{const search=smokeUi.dialog.container.querySelector('.trellis-city-popup input');smokeUi.dialog.container.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();})()`); // CHANGE: complete the required project location before editing garden fields.
    for (const selector of ['[data-setup-next]', '[data-trellis-quickstart=settings-name]']) {
        const point = await run(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});node.scrollIntoView({block:'nearest'});const r=node.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()`); // CHANGE
        for (const type of ['mouseMove','mouseDown','mouseUp']) window.webContents.sendInputEvent({type,...point,button:'left',clickCount:1}); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
    } // CHANGE
    assert.equal(await run(`document.activeElement===document.querySelector('[data-trellis-quickstart=settings-name]')`), true); // CHANGE
    window.webContents.focus(); for (const keyCode of ' Native') window.webContents.sendInputEvent({ type: 'char', keyCode }); // NEW
    await wait(`document.querySelector('[data-trellis-quickstart=settings-name]').value.endsWith(' Native')`, 'native typing after creation'); // NEW
    assert.equal(await run("Math.round(document.querySelector('.trellis-setup .trellis-settings-footer').getBoundingClientRect().top)"), footerTop);
    fs.writeFileSync(path.join(output, 'garden-creation-settings.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await run(`smokeUi.dialog.container.querySelector('[data-setup-next]').click();void 0;`);
    await wait(`!!document.querySelector('[data-setup-panel=use]:not([hidden]) input[value=personal]:checked')`, 'personal default');
    assert.equal(await run("Math.round(document.querySelector('.trellis-setup .trellis-settings-footer').getBoundingClientRect().top)"), footerTop);
    fs.writeFileSync(path.join(output, 'setup-use.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    await run(`smokeUi.dialog.container.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`);
    await wait(`!smokeUi.getCurrentFile().__trellisStarterSetup&&!smokeUi.__trellisGardenHome.creating`, 'created starter saved'); // NEW
    await run(`creationObserver.disconnect();void 0;`); // NEW
    assert.equal(await run(`creationCards.size===2&&Object.values(smokeUi.editor.graph.model.cells).filter(cell=>cell.getAttribute?.('garden_module')==='1').length===1`), true); // CHANGE: the first save gets its own cover without duplicating the starter garden.
    } finally { ipcMain.removeListener('rendererReq', intercept); ipcMain.on('rendererReq', handler); } // NEW
    fs.writeFileSync(path.join(output, 'garden-loading-checks.json'), JSON.stringify({ ok: true, keyboardCancellation: true, measuredPages: true, recoveryPrompt: true, continuousDownload: true, managedReadiness: true, opaqueCreation: true, creationNativeInput: true })); // CHANGE
}; // NEW
