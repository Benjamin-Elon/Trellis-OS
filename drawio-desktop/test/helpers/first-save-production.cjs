/** Exercise initial-save feedback through the shipped editor, real IPC and disposable native services. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { ipcMain } = require('electron'); // NEW

module.exports = async function firstSave({ window, until, output }) { // NEW
    const run = source => window.webContents.executeJavaScript(source, true); // NEW
    const wait = (source, label) => until(() => run(source), label, 90000); // NEW
    const scenarios = []; // NEW
    await run(`window.firstSaveSamples=[];window.firstSaveSyncSamples=[];window.TrellisGardenCreationTiming=sample=>{if(sample.phase.startsWith('first-save:'))firstSaveSamples.push({...sample,at:Date.now()});};window.TrellisSyncTiming=sample=>firstSaveSyncSamples.push({at:Date.now(),phase:sample.phase,operationId:sample.operationId,durationMs:sample.durationMs});void 0;`); // NEW
    /** Start with the actual Private/Shared Projects action; stop at mounted Settings before measuring. */ // NEW
    async function create(kind, name) { // NEW
        await run(`smokeUi.editor.graph.__trellisQuickstart?.close();smokeUi.hideDialog();TrellisGardenHome.showProjects(smokeUi);void 0;`); // NEW
        await wait(`!![...smokeUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(button=>button.textContent===${JSON.stringify(kind + ' garden')}&&!button.disabled)`, kind + ' project action'); // NEW
        await run(`(()=>{const state=smokeUi.__trellisGardenHome;[...state.projectsRoot.querySelectorAll('button')].find(button=>button.textContent===${JSON.stringify(kind + ' garden')}).click();state.actionPanel.querySelector('[aria-label="Project name"]').value=${JSON.stringify(name)};[...state.actionPanel.querySelectorAll('button')].find(button=>button.textContent==='Create project').click();})()`); // NEW
        await wait(`!!smokeUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-save]')`, kind + ' initial Settings'); // NEW
        await run(`(()=>{const form=smokeUi.dialog.container,search=form.querySelector('[data-trellis-quickstart=settings-city] .trellis-city-popup input');form.querySelector('.trellis-location-modes button:first-child').click();search.closest('.trellis-city-picker').open=true;search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();form.querySelector('[data-setup-next]').click();window.firstSaveForm=form;window.firstSaveName=form.querySelector('[data-trellis-quickstart=settings-name]');firstSaveName.value=${JSON.stringify(name)};form.querySelector('[data-setup-next]').click();window.firstSaveSaveCount=0;const file=smokeUi.getCurrentFile(),save=file.save;file.save=function(...args){firstSaveSaveCount++;if(window.firstSaveHold){window.firstSaveRelease=()=>save.apply(file,args);window.firstSaveFail=()=>args[2](new Error('Injected first save failure'));return;}return save.apply(file,args);};window.firstSaveSampleStart=firstSaveSamples.length;window.firstSaveSyncStart=firstSaveSyncSamples.length;})()`); // NEW
    } // NEW
    /** Capture pending UI using Chromium's actual inertness, computed visibility and keyboard focus. */ // NEW
    async function pending(message, screenshot) { // NEW
        await wait(`document.querySelector('.trellis-garden-loading [role=status]')?.textContent===${JSON.stringify(message)}`, message); // NEW
        const state = await run(`(()=>{const loader=document.querySelector('.trellis-garden-loading');return {visible:loader.getClientRects().length>0&&!loader.hidden,settingsMounted:firstSaveForm.isConnected,settingsInert:firstSaveForm.closest('.geDialog').inert,focused:loader.contains(document.activeElement),indeterminate:!loader.querySelector('progress').hasAttribute('value'),actions:[...loader.querySelectorAll('button')].filter(button=>!button.hidden).length};})()`); // NEW
        assert.deepEqual(state, { visible: true, settingsMounted: true, settingsInert: true, focused: true, indeterminate: true, actions: 0 }); // NEW
        fs.writeFileSync(path.join(output, screenshot), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    async function completed(kind, controlled) { // NEW
        await wait(`!smokeUi.getCurrentFile()?.__trellisStarterSetup&&!document.querySelector('.trellis-garden-loading')&&!firstSaveForm.isConnected`, kind + ' setup completed'); // NEW
        const result = await run(`({kind:${JSON.stringify(kind)},controlled:${controlled},samples:firstSaveSamples.slice(firstSaveSampleStart),rendererPhases:firstSaveSyncSamples.slice(firstSaveSyncStart),saveCalls:firstSaveSaveCount})`); // NEW
        assert.equal(result.samples.at(-1).outcome, 'completed'); scenarios.push(result); // NEW
        fs.writeFileSync(path.join(output, 'first-save-checks.json'), JSON.stringify({ scenarios, methodology: 'One recovery control plus one fresh private and one fresh Shared-action project, serially in one disposable production profile. External HTTP resources are blocked by the host; no second peer, live replication or invitation delivery. Controlled recovery timings include deliberate waits and are excluded from performance findings.' }, null, 2)); // NEW
    } // NEW

    await create('Private', 'First save recovery'); // NEW
    await run(`window.firstSaveHold=true;firstSaveForm.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
    await pending('Saving your garden project…', 'first-save-saving.png'); // NEW
    await run('firstSaveFail();void 0;'); // NEW
    await wait(`!document.querySelector('.trellis-garden-loading')&&firstSaveForm.textContent.includes('Injected first save failure')`, 'Settings restored after failed save'); // NEW
    assert.equal(await run(`firstSaveName.value==='First save recovery'&&document.activeElement===firstSaveForm.querySelector('[data-trellis-quickstart=settings-save]')&&document.activeElement.textContent==='Retry'&&!document.activeElement.disabled`), true); // NEW
    const [handler] = ipcMain.listeners('rendererReq'); assert.ok(handler); let held; // NEW
    const intercept = (event, args) => { if (args.action === 'trellisGardenLibrary' && args.method === 'completeStarter') { held = { event, args }; return; } return handler(event, args); }; // NEW
    ipcMain.removeListener('rendererReq', handler); ipcMain.on('rendererReq', intercept); // NEW
    try { // NEW
        await run(`firstSaveForm.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
        await pending('Saving your garden project…', 'first-save-retrying.png'); await run('window.firstSaveHold=false;firstSaveRelease();void 0;'); // NEW
        await until(() => !!held, 'setup completion IPC held', 90000); // NEW
        await pending('Finishing project setup…', 'first-save-finishing.png'); // NEW
        held.event.sender.send('mainResp', { reqId: held.args.reqId, error: true, msg: 'Injected setup completion failure' }); held = null; // NEW
        await wait(`!document.querySelector('.trellis-garden-loading')&&firstSaveForm.textContent.includes('Injected setup completion failure')`, 'Settings restored after failed setup completion'); // NEW
        assert.equal(await run('firstSaveSaveCount'), 2); // NEW
    } finally { ipcMain.removeListener('rendererReq', intercept); ipcMain.on('rendererReq', handler); if (held) void handler(held.event, held.args); } // NEW
    await run(`firstSaveForm.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); await completed('recovery', true); // NEW
    assert.equal(await run('firstSaveSaveCount'), 2); // NEW

    for (const kind of ['Private', 'Shared']) { // NEW
        await create(kind, 'First save measured ' + kind); // NEW
        await run(`window.firstSaveHold=false;firstSaveForm.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
        await completed(kind.toLowerCase(), false); // NEW
        assert.equal(await run('firstSaveSaveCount'), 1); // NEW
    } // NEW
    console.log('FIRST_SAVE_ARTIFACTS:', output); // NEW
}; // NEW
