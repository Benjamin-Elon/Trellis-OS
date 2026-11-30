/** Real Chromium and production Home/Settings; only file and library completion are controlled, with no daemon. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
module.exports = async function firstSaveFeedback({ run, win, output }) { // NEW
    async function wait(source) { for (let index = 0; index < 250; index++) { if (await run(source)) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw Error('Initial-save feedback did not reach: ' + source); } // NEW
    await run(` // NEW
        window.feedbackFile=null;window.feedbackSaves=0;window.feedbackCompletions=0;ui.getCurrentFile=()=>feedbackFile; // NEW
        window.LocalFile=class {constructor(_ui,data,name){this.data=data;this.name=name;}setModified(value){this.modified=value;}isModified(){return !!this.modified;}isEditable(){return true;}getTitle(){return this.name;}save(_force,done,fail){feedbackSaves++;window.feedbackSaveDone=done;window.feedbackSaveFail=fail;}}; // NEW
        ui.readGraphFile=(done,_fail,filename)=>done({path:filename},mxUtils.getXml(new mxCodec().encode(graph.model)),{},'Feedback.drawio',false); // NEW
        ui.fileLoaded=file=>{feedbackFile=file;ui.editor.fireEvent(new mxEventObject('fileLoaded'));}; // NEW
        graph.__trellisModules={};graph.__trellisTaskManager={};graph.__trellisRoadmapManager={}; // NEW
        Trellis.users.restorePortableLogin=async()=>({ok:true,user:Trellis.users.getCurrentUser()});Trellis.users.isLoggedIn=()=>true; // NEW
        const metadata=TrellisProjectLicense.metadata(ui).cell,initialMetadata=metadata.value.cloneNode(true);initialMetadata.removeAttribute(TrellisProjectLicense.ATTR);graph.model.setValue(metadata,initialMetadata);TrellisProjectLicense.write(ui,TrellisProjectLicense.initialize(null,new Date().getFullYear(),true)); // NEW: reset the preceding synthetic legacy declaration before starting an independent fresh-project scenario.
        trellisGardenLibrary.completeStarter=()=>{feedbackCompletions++;return new Promise((done,fail)=>{window.feedbackSetupDone=done;window.feedbackSetupFail=fail;});}; // NEW
        const value=garden.value.cloneNode(true);value.removeAttribute(TrellisReferenceCore.ATTR);for(const kind of TrellisReferenceCore.CATALOGS)value.removeAttribute(kind);value.setAttribute('trellis_reference_pending','1');graph.model.setValue(garden,value); // NEW: the controlled scenario starts with a genuinely uninitialized reference store.
        window.feedbackResult=null;window.feedbackOpening=TrellisGardenHome.openPath(ui,'/feedback-only.drawio',{creating:true}).then(result=>feedbackResult=result,error=>{feedbackResult=String(error);});void 0; // NEW
    `); // NEW
    await wait(`!!document.querySelector('[data-trellis-quickstart=settings-save]')&&!document.querySelector('.trellis-garden-loading')`); // NEW
    await run(`window.feedbackForm=document.querySelector('.trellis-settings-dialog');window.feedbackName=feedbackForm.querySelector('[data-trellis-quickstart=settings-name]');feedbackName.value='Preserved native draft';feedbackForm.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); // NEW
    await wait('feedbackSaves===1'); // NEW
    assert.deepEqual(await run(`(()=>{const cover=document.querySelector('.trellis-garden-loading');return {visible:!!cover?.getClientRects().length,focus:cover.contains(document.activeElement),inert:feedbackForm.closest('.geDialog').inert,indeterminate:!cover.querySelector('progress').hasAttribute('value'),stage:cover.querySelector('[role=status]').textContent};})()`), { visible: true, focus: true, inert: true, indeterminate: true, stage: 'Saving your garden project…' }); // NEW
    fs.writeFileSync(path.join(output, 'first-save-native-saving.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await run(`feedbackSaveFail(new Error('Native controlled save failure'));void 0;`); // NEW
    await wait(`!document.querySelector('.trellis-garden-loading')&&feedbackForm.textContent.includes('Native controlled save failure')`); // NEW
    assert.equal(await run(`feedbackName.value==='Preserved native draft'&&document.activeElement===feedbackForm.querySelector('[data-trellis-quickstart=settings-save]')&&document.activeElement.textContent==='Retry'&&!document.activeElement.disabled`), true); // NEW
    await run(`feedbackForm.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); await wait('feedbackSaves===2'); // NEW
    await run('feedbackSaveDone();void 0;'); await wait('feedbackCompletions===1'); // NEW
    assert.equal(await run(`document.querySelector('.trellis-garden-loading [role=status]').textContent`), 'Finishing project setup…'); // NEW
    fs.writeFileSync(path.join(output, 'first-save-native-finishing.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    await run(`feedbackSetupFail(new Error('Native controlled library failure'));void 0;`); // NEW
    await wait(`!document.querySelector('.trellis-garden-loading')&&feedbackForm.textContent.includes('Native controlled library failure')`); // NEW
    await run(`feedbackForm.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`); await wait('feedbackCompletions===2'); // NEW
    assert.equal(await run('feedbackSaves'), 2); await run('feedbackSetupDone({ok:true});void 0;'); // NEW
    await wait(`feedbackResult===true&&!document.querySelector('.trellis-garden-loading,.trellis-settings-dialog')`); // NEW
    assert.equal(await run('!!ui.__trellisGardenOpening'), false); console.log('FIRST_SAVE_FEEDBACK:passed'); // NEW
}; // NEW
