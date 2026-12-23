/** Exercise ordinary Settings persistence with production forms, editor commits and save presentation in Chromium. */ // NEW
const { captureHiddenFrame } = require('./renderer-observation.cjs');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
module.exports = async function settingsSaveFeedback({ run, win, output }) { // NEW
    async function wait(source) { for (let index = 0; index < 250; index++) { if (await run(source)) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw Error('Settings save feedback did not reach: ' + source); } // NEW
    await run(fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-editing-holds.js'), 'utf8') + '\n;void 0;'); // NEW
    await run(` // NEW
        window.settingsFeedbackSaves=0;window.settingsFeedbackApplications=0;window.settingsFeedbackStatuses=[]; // NEW
        window.settingsFeedbackFile={isEditable:()=>true,getTitle:()=> 'Settings feedback',save(_force,done,fail,_fourth,_fifth,cancel){settingsFeedbackSaves++;window.settingsSaveDone=done;window.settingsSaveFail=fail;window.settingsSaveCancel=cancel;}}; // NEW
        window.settingsFeedbackCurrent=settingsFeedbackFile;ui.getCurrentFile=()=>settingsFeedbackCurrent; // NEW
        window.settingsFeedbackEditors=TrellisEditingHolds.create(ui,{isCollaborative:()=>false,status:message=>settingsFeedbackStatuses.push(message),release:async()=>{}}); // NEW
        Trellis.sharing={registerObjectForm:config=>(window.settingsFeedbackEditor=settingsFeedbackEditors.registerForm(config))}; // NEW
        window.settingsFeedbackListener=(_sender,event)=>{if(event.getProperty('edit').changes.some(change=>change instanceof mxValueChange&&change.cell===garden))settingsFeedbackApplications++;};graph.model.addListener(mxEvent.CHANGE,settingsFeedbackListener); // NEW
        void 0; // NEW
    `); // NEW
    await run(`graph.__trellisSettings.open({garden,tab:'garden'})`); // NEW
    await run(` // NEW
        window.settingsFeedbackForm=document.querySelector('.trellis-settings-dialog');window.settingsFeedbackButton=settingsFeedbackForm.querySelector('[data-trellis-quickstart=settings-save]'); // NEW
        window.settingsFeedbackName=settingsFeedbackForm.querySelector('[data-trellis-quickstart=settings-name]');settingsFeedbackName.value='Ordinary saved garden';settingsFeedbackName.dispatchEvent(new Event('input',{bubbles:true})); // NEW
        settingsFeedbackButton.click();window.settingsFeedbackDuplicate=settingsFeedbackEditor.commit();void 0; // NEW
    `); // NEW
    await wait('settingsFeedbackSaves===1'); // NEW
    assert.deepEqual(await run(`(()=>{const cover=document.querySelector('.trellis-garden-loading');return{visible:!!cover?.getClientRects().length,focus:cover.contains(document.activeElement),inert:settingsFeedbackForm.closest('.geDialog').inert,indeterminate:!cover.querySelector('progress').hasAttribute('value'),stage:cover.querySelector('[role=status]').textContent,applied:settingsFeedbackApplications,disabled:settingsFeedbackButton.disabled,retained:settingsFeedbackForm.isConnected};})()`), { visible: true, focus: true, inert: true, indeterminate: true, stage: 'Saving your garden project…', applied: 1, disabled: true, retained: true }); // NEW
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // NEW
    fs.writeFileSync(path.join(output, 'settings-native-saving.png'), (await captureHiddenFrame(win.webContents)).toPNG()); // NEW
    await run(`settingsSaveFail(new Error('Controlled Settings disk failure'));void 0;`); // NEW
    await wait(`!document.querySelector('.trellis-garden-loading')&&settingsFeedbackForm.textContent.includes('Controlled Settings disk failure')`); // NEW
    assert.equal(await run(`settingsFeedbackForm.textContent.includes('project has not been saved')&&settingsFeedbackName.value==='Ordinary saved garden'&&document.activeElement===settingsFeedbackButton&&settingsFeedbackButton.textContent==='Retry'&&!settingsFeedbackButton.disabled`), true); // NEW
    assert.equal(await run('settingsFeedbackDuplicate'), false); // NEW
    await run('settingsFeedbackButton.click();void 0;'); await wait('settingsFeedbackSaves===2'); // NEW
    await run('settingsSaveCancel();void 0;'); await wait(`!document.querySelector('.trellis-garden-loading')&&!settingsFeedbackButton.disabled`); // NEW
    assert.equal(await run('settingsFeedbackForm.isConnected&&settingsFeedbackApplications===1'), true); // NEW
    await run('settingsFeedbackButton.click();void 0;'); await wait('settingsFeedbackSaves===3'); // NEW
    await run('settingsSaveDone();void 0;'); await wait(`!document.querySelector('.trellis-garden-loading,.trellis-settings-dialog')`); // NEW
    assert.equal(await run('settingsFeedbackApplications'), 1); // NEW
    // Personal-only and unchanged confirmation must not submit the project. // NEW
    await run(`graph.__trellisSettings.open({garden,tab:'garden'})`); // NEW
    await run(`document.querySelector('[data-trellis-quickstart=settings-bed-width]').value='1.5';document.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
    await wait(`!document.querySelector('.trellis-settings-dialog')`); assert.equal(await run('settingsFeedbackSaves'), 3); // NEW
    await run(`graph.__trellisSettings.open({garden,tab:'garden'})`); // NEW
    await run(`document.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); await wait(`!document.querySelector('.trellis-settings-dialog')`); // NEW
    assert.equal(await run('settingsFeedbackSaves'), 3); // NEW
    // Hidden-field validation must finish before presenting a save screen. // NEW
    await run(`graph.__trellisSettings.open({garden,tab:'garden'})`); // NEW
    await run(`document.querySelector('[data-trellis-quickstart=settings-name]').value='Invalid defaults';document.querySelector('[data-trellis-quickstart=settings-bed-width]').value='0';document.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
    await wait(`document.querySelector('.trellis-settings-error').textContent.includes('positive numbers')`); // NEW
    assert.equal(await run(`!document.querySelector('.trellis-garden-loading')&&settingsFeedbackSaves===3`), true); await run('ui.hideDialog();void 0;'); // NEW
    // Navigation commits retain the mounted form when closeAfter is false. // NEW
    await run(`graph.__trellisSettings.open({garden,tab:'garden'})`); // NEW
    await run(`document.querySelector('[data-trellis-quickstart=settings-name]').value='Kept open';window.settingsKeepResult=settingsFeedbackEditor.commit({closeAfter:false});void 0;`); await wait('settingsFeedbackSaves===4'); // NEW
    await run(`settingsSaveFail(new Error('Retained form save failed'));void 0;`); assert.equal(await run('settingsKeepResult'), false); // NEW
    await run('window.settingsKeepRetry=settingsFeedbackEditor.commit({closeAfter:false});void 0;'); await wait('settingsFeedbackSaves===5'); // NEW
    await run('settingsSaveDone();void 0;'); assert.equal(await run('settingsKeepRetry'), true); // NEW
    assert.equal(await run(`!!document.querySelector('.trellis-settings-dialog')&&!document.querySelector('.trellis-garden-loading')&&document.querySelector('.trellis-settings-error').hidden`), true); await run('ui.hideDialog();void 0;'); // NEW
    // A late completion belongs to the original file and must not close replacement Settings. // NEW
    await run(`graph.__trellisSettings.open({garden,tab:'garden'})`); // NEW
    await run(`document.querySelector('[data-trellis-quickstart=settings-name]').value='Obsolete save';window.settingsObsoleteResult=settingsFeedbackEditor.commit();void 0;`); await wait('settingsFeedbackSaves===6'); // NEW
    await run(`window.settingsObsoleteDone=settingsSaveDone;ui.hideDialog();settingsFeedbackCurrent={isEditable:()=>true,getTitle:()=> 'Replacement'};ui.editor.fireEvent(new mxEventObject('fileLoaded'));void 0;`); // NEW
    await wait(`!document.querySelector('.trellis-garden-loading')`); assert.equal(await run('settingsObsoleteResult'), false); // NEW
    await run(`graph.__trellisSettings.open({garden,tab:'garden'})`); // NEW
    await run('settingsObsoleteDone();void 0;'); // NEW
    assert.equal(await run(`!!document.querySelector('.trellis-settings-dialog')&&!ui.__trellisGardenOpening`), true); // NEW
    await run('ui.hideDialog();graph.model.removeListener(settingsFeedbackListener);settingsFeedbackEditors.reset();delete Trellis.sharing;void 0;'); // NEW
    console.log('SETTINGS_SAVE_FEEDBACK:passed'); // NEW
}; // NEW
