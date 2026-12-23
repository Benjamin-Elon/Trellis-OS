/** Exercise first-attempt creation, readiness delays, retry, history and reopening through the actual production UI. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs');
const { fullImage } = require('./project-images.cjs'); // CHANGE: the real creation form requires an explicit project cover. // NEW
module.exports = async function firstOpen({ window, until }) { // NEW
    const run = source => window.webContents.executeJavaScript(source, true); // NEW
    const wait = (source, label) => until(() => run(source), label, 20000); // NEW
    const session = await run('trellisIdentity.getSession()'); assert.ok(session?.identityId); // CHANGE: the shared production host authenticates before initial file loading.
    await wait(`document.querySelector('.trellis-splash-account-host .trellis-account-name')?.textContent===${JSON.stringify(session.username)}`, 'first-open identity'); // CHANGE
    await run(`(async()=>{const session=await trellisIdentity.getSession();await trellisIdentity.saveProfile({identityId:session.identityId,generation:session.generation,profile:{displayName:'First Open'}});})()`); // CHANGE: share the fixture's expected public name explicitly.
    for (const [index, mode] of (process.env.TRELLIS_FIRST_OPEN_SCENARIOS === 'retry' ? ['retry'] : process.env.TRELLIS_FIRST_OPEN_SCENARIOS === 'normal' ? ['delayed', 'warm'] : ['delayed', 'warm', 'retry']).entries()) { // NEW
        await run(`while(smokeUi.dialogs?.length)smokeUi.hideDialog();smokeUi.pickFile();void 0;`); // NEW
        await wait(`!!smokeUi.__trellisGardenHome.privateRows?.querySelector('.trellis-home-form') || [...document.querySelectorAll('button')].some(button=>button.dataset.quickstartProjectKind==='project'&&!button.disabled)`, 'private project creation controls'); // NEW
        if (mode === 'delayed') await run(`window.firstOpenReady=Trellis.sharing.whenDocumentReady;window.firstOpenGate=new Promise(resolve=>window.releaseFirstOpen=resolve);Trellis.sharing.whenDocumentReady=()=>firstOpenGate.then(()=>firstOpenReady());void 0;`); // NEW
        if (mode === 'retry') await run(`(()=>{
            // Reject once at the native permission boundary so the real model
            // rollback, factory error propagation and Retry all run together.
            const core = window.TrellisPermissionCore;
            window.TrellisPermissionCore = { ...core, validateTransition(...args) {
                if (!smokeUi.editor.graph.__trellisModuleCreation?.gardenId) return core.validateTransition(...args);
                window.TrellisPermissionCore = core;
                return {allowed:false,reason:'The project is temporarily read-only.'};
            }};
        })()`);
        const name = 'First open ' + mode; // NEW
        await run(`(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot;root.querySelector('summary[aria-label="Create"]').click();[...root.querySelectorAll('button')].find(button=>button.dataset.quickstartProjectKind==='project').click();root.querySelector('input[aria-label="Project name"]').value=${JSON.stringify(name)};const form=smokeUi.__trellisGardenHome.creationForm;form.querySelector('.trellis-avatar-control').trellisAvatarStorageKey.write(${JSON.stringify(fullImage)});form.requestSubmit();form.requestSubmit();})()`); // NEW
        await wait(`[...document.querySelectorAll('button')].some(button=>button.textContent==='Use these details') || [...document.querySelectorAll('.trellis-garden-loading button')].some(button=>button.textContent==='Retry') || smokeUi.getCurrentFile()?.fileObject?.path?.includes(${JSON.stringify(name)})`, 'project profile review or project opening'); // CHANGE: creation requires a deliberate public-profile snapshot.
        await run(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Use these details')?.click();void 0;`); // CHANGE
        if (mode === 'delayed') { // NEW
            await wait(`!!smokeUi.getCurrentFile()?.fileObject?.path?.includes('First open delayed')`, 'created project opens while readiness is delayed'); // NEW
            assert.equal(await run(`Object.values(smokeUi.editor.graph.model.cells).filter(cell=>cell.getAttribute?.('garden_module')==='1').length`), 0); // NEW
            assert.equal(await run(`!!document.querySelector('.trellis-garden-loading-starter')`), true); // NEW: delayed readiness must not expose the new editor.
            await run(`Trellis.sharing.whenDocumentReady=firstOpenReady;releaseFirstOpen();void 0;`); // NEW
        } // NEW
        if (mode === 'retry') { // NEW
            await wait(`[...document.querySelectorAll('.trellis-garden-loading button')].some(button=>button.textContent==='Retry')`, 'recoverable first attempt'); // CHANGE
            assert.match(await run(`document.querySelector('.trellis-garden-loading-starter').textContent`), /project is temporarily read-only/);
            assert.equal(await run(`smokeUi.editor.graph.model.getChildCount(smokeUi.editor.graph.getDefaultParent())`), 0);
            assert.equal(await run(`trellisGardenLibrary.list().then(result=>result.gardens.length)`), index + 1); // NEW
            await run(`window.firstOpenRecovery=document.querySelector('.trellis-garden-loading-starter');[...firstOpenRecovery.querySelectorAll('button')].find(button=>button.textContent==='Retry').click();void 0;`); // CHANGE
            await wait(`!firstOpenRecovery.isConnected`, 'retry opens the existing project'); // NEW
        } // NEW
        await wait(`!!smokeUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-city]')`, 'required settings before starter completion'); // CHANGE
        await run(`(()=>{const dialog=smokeUi.dialog.container,search=dialog.querySelector('.trellis-city-popup input'),units=dialog.querySelector('[data-trellis-quickstart=settings-units]');dialog.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // CHANGE: creation and retry finish through the same explicit settings confirmation as ordinary users.
        await wait(`(()=>{const error=document.querySelector('.trellis-home-open');if(error)throw new Error(error.textContent);return !smokeUi.__trellisGardenHome.creating&&!smokeUi.getCurrentFile()?.__trellisSaveBatch&&Object.values(smokeUi.editor.graph.model.cells).some(cell=>cell.getAttribute?.('garden_module')==='1');})()`, 'complete starter cluster on first opening'); // NEW
        await wait(`Trellis.users.isProjectOwner() && [...document.querySelectorAll('button')].some(button => button.textContent === 'Invite people' && button.getClientRects().length)`, 'optional invitation for the first Project Owner');
        assert.equal(await run(`Object.values(smokeUi.editor.graph.model.cells).filter(cell => cell.getAttribute?.('garden_module')==='1').every(garden => !garden.getAttribute('trellis_owner_user_id') && Trellis.users.managesGarden(garden))`), true);
        if (index === 0) {
            await run(`[...document.querySelectorAll('button')].find(button => button.textContent === 'Invite people' && button.getClientRects().length).click(); void 0;`);
            await wait(`!!smokeUi.editor.graph.__trellisShareInvitation`, 'invitation opens without a selection');
            assert.deepEqual(await run(`[...smokeUi.editor.graph.__trellisShareInvitation.querySelectorAll('input[type=radio]')].map(input => input.value).sort()`), ['coordinator', 'gardener', 'visitor']);
            await run(`smokeUi.editor.graph.__trellisShareInvitation.querySelector('[data-trellis-quickstart=mode-close]').click(); void 0;`);
        }
        await run(`Trellis.history.refresh().then(()=>Trellis.history.flushForSharing()).then(()=>true)`); // NEW
        await wait(`!!smokeUi.editor.graph.__ccHistoryStorage && Number.isFinite(smokeUi.editor.graph.__ccHistoryStorage.historyBytes)`, 'initialized native history'); // NEW
        const state = await run(`(()=>{const graph=smokeUi.editor.graph,file=smokeUi.getCurrentFile();return {counts:['garden_module','team_module','task_module','roadmap_module'].map(flag=>Object.values(graph.model.cells).filter(cell=>cell.getAttribute?.(flag)==='1').length),path:file.fileObject.path,conflict:!!file.inConflictState,history:Trellis.history.list().length,size:graph.__ccDiagramStorageBytes,warning:graph.__ccHistoryWarning||'',status:smokeUi.editor.getStatus()};})()`); // NEW
        assert.deepEqual(state.counts, [1, 1, 1, 1]); assert.equal(state.conflict, false); assert.ok(state.history > 0); assert.ok(state.size > 0); assert.equal(state.warning, ''); // NEW
        assert.doesNotMatch(state.status, /file has been modified|Shared history export failed/i); // NEW
        const projects = await run(`trellisGardenLibrary.list().then(result=>result.gardens.map(entry=>({name:entry.projectName||entry.name,pending:entry.starterPending,path:entry.path})))`); // NEW
        assert.equal(projects.length, index + 1); assert.equal(projects.find(entry => entry.path === state.path).pending, false); // NEW
        await run(`while(smokeUi.dialogs?.length)smokeUi.hideDialog();new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,()=>resolve(true),reject))`); // NEW
        await run(`smokeUi.fileLoaded(null,true).then(()=>TrellisGardenHome.openPath(smokeUi,${JSON.stringify(state.path)})).then(()=>Trellis.sharing.whenDocumentReady()).then(()=>Trellis.history.refresh()).then(()=>true)`); // NEW
        assert.deepEqual(await run(`['garden_module','team_module','task_module','roadmap_module'].map(flag=>Object.values(smokeUi.editor.graph.model.cells).filter(cell=>cell.getAttribute?.(flag)==='1').length)`), [1, 1, 1, 1]); // NEW
        const reopenedRoster = await run(`(() => { // NEW
            const graph = smokeUi.editor.graph, cells = Object.values(graph.model.cells); // NEW
            const [role, ...duplicates] = cells.filter(cell => /(?:^|;)role_card=1(?:;|$)/.test(cell.style || '')); // NEW
            const main = cells.find(cell => cell.getAttribute?.('board_role') === 'main'); // NEW
            return { duplicates: duplicates.length, linkedToAdmin: role?.getAttribute('trellis_role_user_id') === Trellis.users.getCurrentUser().id, // NEW
                roster: graph.__trellisTaskManager.getBoardRoleRoster(main).map(({ name, roleTitle }) => ({ name, roleTitle })) }; // NEW
        })()`); // NEW
        assert.deepEqual(reopenedRoster, { duplicates: 0, linkedToAdmin: true, roster: [{ name: 'First Open', roleTitle: 'Project Owner' }] }); // NEW
        if (mode === 'delayed') { // NEW: exercise the real watcher and status event delegation against this fixture's saved file.
            const accepted = fs.readFileSync(state.path, 'utf8'); fs.writeFileSync(state.path, accepted + '\n<!-- External test edit -->'); // NEW
            await wait(`!!smokeUi.statusContainer.querySelector('[data-action="statusFunction"] button')`, 'external modification recovery notice'); // NEW
            window.webContents.focus(); await run(`smokeUi.statusContainer.querySelector('[data-action="statusFunction"] button').focus();void 0;`); // NEW
            window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); // NEW
            await wait(`!!document.querySelector('.trellis-collaboration-dialog [aria-label="Garden project collaboration"]')`, 'keyboard activation opens current project sharing'); // CHANGE
            assert.equal(fs.readFileSync(state.path, 'utf8'), accepted); // NEW: unexpected bytes were preserved, never imported as accepted project content.
            await run(`[...document.querySelector('.trellis-collaboration-dialog').querySelectorAll('button')].find(button=>button.textContent==='Close').click();void 0;`); // NEW
        } // NEW
    } // NEW
}; // NEW
