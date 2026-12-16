/** Verify community feedback through production Chromium, Settings, preload and native services. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { ipcMain } = require('electron'), { fullImage } = require('./project-images.cjs'); // NEW: hold only this fixture's native create request while inspecting its pending presentation.
module.exports = async function communityCreation({ window, until, output }) { // NEW
    const run = source => window.webContents.executeJavaScript(source, true); // NEW
    const wait = (source, label) => until(() => run(source), label, 60000); // NEW
    async function projects() { // NEW
        await run('TrellisGardenHome.showProjects(smokeUi);void 0'); // NEW
        await wait("[...smokeUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].some(b=>b.textContent==='Garden community'&&!b.disabled)", 'community creation controls'); // NEW
    } // NEW
    async function settings() { // NEW
        await wait("!!smokeUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-city]')", 'community first garden Settings'); // NEW
        await run('window.communitySettingsReadyAt=performance.now()'); // NEW
        await run(`(()=>{const dialog=smokeUi.dialog.container,search=dialog.querySelector('[data-trellis-quickstart=settings-city] .trellis-city-popup input');dialog.querySelector('.trellis-location-modes button:first-child').click();search.closest('.trellis-city-picker').open=true;search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();window.communitySettingsSubmitAt=performance.now();dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // CHANGE: use the current project Settings without a retired garden-units control.
    } // NEW
    async function create(name, diagramId) { // NEW
        await projects(); // NEW
        if (process.env.TRELLIS_COMMUNITY_CREATION_TIMING === '1') await run("window.communityCreationTimings=[];window.TrellisGardenHomeTiming=sample=>{if(sample.phase.startsWith('community-create:'))communityCreationTimings.push(sample);};void 0"); // CHANGE: the timing-hook function must not cross Electron's structured-clone boundary.
        if (diagramId !== '__new') await wait(`smokeUi.__trellisGardenHome.libraryProjects.some(g=>g.diagramId===${JSON.stringify(diagramId)}&&g.available&&g.canRename)`, 'existing garden administrator access'); // NEW
        await run(`(()=>{ // NEW
            const state=smokeUi.__trellisGardenHome;state.layoutControls[1].click(); // CHANGE: reproduce creation while List view is selected.
            [...state.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Garden community').click(); // NEW
            const form=state.actionPanel.querySelector('form'); // NEW
            form.querySelector('[aria-label="Community name"]').value=${JSON.stringify(name)}; // NEW
            form.querySelector('[aria-label="Community description"]').value='Neighbors growing food and sharing ideas.'; form.querySelector('[aria-label="Garden description"]').value='Vegetables, herbs, and pollinator-friendly planting.'; // NEW
            const garden=form.querySelector('[aria-label="Garden project"]'); garden.value=${JSON.stringify(diagramId)}; garden.dispatchEvent(new Event('change')); // NEW
            if(garden.value!==${JSON.stringify(diagramId)})throw new Error('Requested garden is missing from the eligible selector'); // NEW
            form.querySelector('[aria-label="New garden name"]').value='First feedback garden'; // NEW
            const imageField=form.querySelector('.trellis-project-image-field');if(garden.value==='__new'&&(!imageField.getClientRects().length||!imageField.textContent.includes('Project image (optional)')))throw new Error('Optional garden image picker is hidden in List view'); // NEW
            window.communityFeedback=[]; window.communityFeedbackStarted=performance.now(); window.communityOutcomeAt=null; window.communityListAt=null; // NEW
            window.communityFeedbackObserver=new MutationObserver(()=>{ // NEW
                const form=document.querySelector('[data-quickstart-form="community-create"]'),spinner=form?.querySelector('.is-loading'); // NEW
                const atMs=performance.now()-communityFeedbackStarted,state=smokeUi.__trellisGardenHome; // NEW
                if(spinner&&!spinner.hidden)communityFeedback.push({atMs,text:form.querySelector('[data-trellis-quickstart=community-status]').textContent,disabled:[...form.querySelectorAll('input,select,textarea,button')].every(c=>c.disabled),decorative:spinner.getAttribute('aria-hidden'),animation:getComputedStyle(spinner,'::before').animationName,connected:form.isConnected,preview:!!form.querySelector('.trellis-community-creation-preview')?.getClientRects().length,fieldsHidden:[...form.querySelectorAll('input,select,textarea,button')].every(c=>!c.getClientRects().length)}); // CHANGE
                if(communityOutcomeAt===null&&!form&&state.projectsStatus?.textContent==='Community created.')communityOutcomeAt=atMs; // NEW
                if(communityListAt===null&&state.communitiesRows?.textContent.includes(${JSON.stringify(name)}))communityListAt=atMs; // NEW
            }); // NEW
            communityFeedbackObserver.observe(document.body,{childList:true,subtree:true,attributes:true}); // NEW
            form.querySelector('[aria-label="Community name"]').focus(); // NEW
        })()`); // NEW
        await wait("!!document.querySelector('.trellis-city-picker .trellis-city-tree details')", 'community location catalog'); // CHANGE
        await run("(()=>{const picker=document.querySelector('.trellis-city-picker'),search=picker.querySelector('input');picker.open=true;search.value='Buenos';search.dispatchEvent(new Event('input'));picker.querySelector('.trellis-city-tree button').click();document.querySelector('[aria-label=\"Community name\"]').focus();communityFeedbackStarted=performance.now();})()"); // CHANGE: choose through the shared searchable hierarchy.
        let release, intercept; const handlers = ipcMain.listeners('rendererReq'), size = window.getSize(); // NEW
        if (process.env.TRELLIS_COMMUNITY_CREATION_TIMING !== '1') { // NEW: timing runs retain their unmodified native request path.
            assert.equal(handlers.length, 1); const pending = new Promise(resolve => { release = resolve; }); // NEW
            intercept = async (event, args) => { if (args.action === 'trellisGardenCommunities' && args.method === 'create' && args.payload?.name === name) await pending; return handlers[0](event, args); }; // NEW
            ipcMain.removeListener('rendererReq', handlers[0]); ipcMain.on('rendererReq', intercept); // NEW
        } // NEW
        try { // NEW
            if (diagramId === '__new' && process.env.TRELLIS_COMMUNITY_CREATION_TIMING !== '1' && !window.webContents.isOffscreen()) { window.webContents.focus(); window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); } // CHANGE: offscreen fixtures submit the native form without relying on OS key targeting.
            else await run("(()=>{const form=smokeUi.__trellisGardenHome.actionPanel.querySelector('form');if(!form.checkValidity())throw new Error('Invalid fixture fields: '+[...form.elements].filter(c=>c.validity&&!c.validity.valid).map(c=>c.getAttribute('aria-label')).join(', '));form.requestSubmit();})()"); // CHANGE
            if (diagramId === '__new') await settings(); // CHANGE
            if (intercept) { // NEW
                await wait("!!document.querySelector('.trellis-community-creation-preview')?.getClientRects().length", 'pending community preview'); // NEW
                if (diagramId !== '__new') await wait("document.querySelector('.trellis-community-creation-preview img')?.naturalWidth>0", 'saved garden image in preview'); // NEW
                for (const width of [1360, 500]) for (const layout of ['cards', 'list']) { // NEW
                    window.setSize(width, width === 500 ? 760 : 980); await run(`smokeUi.__trellisGardenHome.layoutControls[${layout === 'cards' ? 0 : 1}].click();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`); // NEW
                    const view = await run(`(()=>{const state=smokeUi.__trellisGardenHome,form=state.actionPanel.querySelector('form'),card=form.querySelector('.trellis-community-creation-preview'),r=card.getBoundingClientRect(),image=card.querySelector('.trellis-project-image-frame').getBoundingClientRect(),status=form.querySelector('[data-trellis-quickstart=community-status]');return {name:card.querySelector('h4').textContent,first:card.querySelector('strong').textContent,visible:!!r.width,cardFits:r.width<=640&&card.scrollWidth<=card.clientWidth+1,bodyFits:state.projectsBody.scrollWidth<=state.projectsBody.clientWidth+1,imageFits:image.width<=320&&Math.abs(image.width/image.height-16/9)<.01,statusBelow:status.getBoundingClientRect().top>=r.bottom,fieldsHidden:[...form.querySelectorAll('input,select,textarea,button')].every(c=>!c.getClientRects().length)};})()`); // NEW
                    assert.equal(view.name, name); assert.ok(view.first); for (const key of ['visible', 'cardFits', 'bodyFits', 'imageFits', 'statusBelow', 'fieldsHidden']) assert.equal(view[key], true, width + ' ' + layout + ' ' + key); // NEW
                    await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); await new Promise(resolve => setTimeout(resolve, 150)); fs.writeFileSync(path.join(output, 'community-preview-' + width + '-' + layout + '.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
                } // NEW
            } // NEW
        } finally { release?.(); if (intercept) { ipcMain.removeListener('rendererReq', intercept); ipcMain.on('rendererReq', handlers[0]); } window.setSize(...size); } // NEW: always release the actual service request and restore its original handler.
        try { await wait(`(()=>{const state=smokeUi.__trellisGardenHome,status=state.actionPanel?.querySelector('[data-trellis-quickstart=community-status]');if(status?.style.color.includes('b91c1c'))throw new Error(status.textContent);return state.communities?.some(c=>c.name===${JSON.stringify(name)})&&!state.actionPanel?.isConnected;})()`, 'community creation outcome'); } // NEW
        catch (error) { console.error('COMMUNITY_FEEDBACK_FAILURE:', await run("({panel:smokeUi.__trellisGardenHome.actionPanel?.textContent,status:smokeUi.__trellisGardenHome.projectsStatus?.textContent,dialogs:smokeUi.dialogs.map(d=>d.container.textContent.slice(0,200)),samples:communityFeedback.slice(-2)})")); throw error; } // NEW
        if (diagramId === '__new') { const images=await run(`trellisGardenLibrary.projectImages({diagramId:smokeUi.__trellisGardenHome.communities.find(c=>c.name===${JSON.stringify(name)}).gardens[0].diagramId})`); assert.equal(images.images,null); } // NEW: the completed first garden retains image absence.
        if (process.env.TRELLIS_COMMUNITY_CREATION_TIMING === '1') { await wait("communityCreationTimings.some(sample=>sample.phase==='community-create:total')", 'community display timing'); console.log('COMMUNITY_CREATION_RENDER_TIMING:', JSON.stringify(await run('communityCreationTimings'))); } // NEW
        const samples = await run(`communityFeedbackObserver.disconnect();({samples:communityFeedback,notice:smokeUi.__trellisGardenHome.projectsStatus.textContent,firstFeedbackMs:communityFeedback[0]?.atMs,outcomeMs:communityOutcomeAt,listMs:communityListAt,settingsInputMs:${diagramId === '__new' ? 'communitySettingsSubmitAt-communitySettingsReadyAt' : '0'}})`); // NEW: existing-garden creation does not include its earlier private-garden Settings input.
        assert.ok(samples.samples.some(sample => sample.text === 'Creating your community…' && sample.disabled && sample.decorative === 'true' && sample.connected)); // NEW
        assert.ok(samples.samples.some(sample => sample.preview && sample.fieldsHidden)); // NEW: pending feedback replaces the editable presentation in shipped Chromium.
        assert.equal(samples.notice, 'Community created.'); return samples; // NEW
    } // NEW
    assert.ok((await run('trellisIdentity.getSession()'))?.identityId); // CHANGE: the production host already owns an authenticated, licensed fixture identity.
    const protocol = window.webContents.debugger; if (!protocol.isAttached()) protocol.attach('1.3'); // NEW
    await protocol.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); // NEW
    const existingOnly = process.env.TRELLIS_COMMUNITY_CREATION_CASE === 'existing'; // NEW: each scenario starts in a clean production process.
    let fresh = null, existing = null; // NEW
    if (!existingOnly) { fresh = await create('New garden community', '__new'); assert.ok(fresh.samples.every(sample => sample.animation === 'none')); } // NEW
    await protocol.sendCommand('Emulation.setEmulatedMedia', { features: [] }); // NEW
    if (existingOnly) { // NEW
        await projects(); // NEW
        await run("(()=>{const state=smokeUi.__trellisGardenHome;state.creationButtons.find(b=>b.dataset.quickstartProjectKind==='private').click();state.creationForm.querySelector('input').value='Existing feedback garden';state.creationForm.requestSubmit();})()"); // NEW
        await settings(); await wait('!smokeUi.__trellisGardenHome.creating', 'existing garden preparation'); // NEW
        await projects(); await run('smokeUi.__trellisGardenHome.projectLoadHeaders.private.reload.click()'); // NEW
        const diagramId = await until(() => run("smokeUi.__trellisGardenHome.libraryProjects.find(g=>g.name==='Existing feedback garden')?.diagramId"), 'existing garden listing'); // NEW
        await run(`(async()=>{const value=await trellisGardenLibrary.projectImages({diagramId:${JSON.stringify(diagramId)}});await trellisGardenLibrary.setProjectImage({diagramId:${JSON.stringify(diagramId)},target:'full',image:${JSON.stringify(fullImage)},expectedVersion:value.versions.full});})()`); // NEW: the existing-garden scenario previews a real saved project image.
        await run('smokeUi.__trellisGardenHome.projectLoadHeaders.private.reload.click();void 0'); await wait(`(()=>{const garden=smokeUi.__trellisGardenHome.libraryProjects.find(g=>g.diagramId===${JSON.stringify(diagramId)});return !!(garden?.projectImages||garden?.summary?.projectImages)?.full;})()`, 'existing garden image display snapshot'); // CHANGE: native snapshots keep display images under their summary until persisted.
        existing = await create('Existing garden community', diagramId); assert.ok(existing.samples.some(sample => sample.animation === 'trellis-projects-loading')); // NEW
    } // NEW
    fs.writeFileSync(path.join(output, 'community-creation.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    const result = { ok: true, scenario: existingOnly ? 'existing' : 'new', newGarden: fresh, existingGarden: existing, keyboardSubmission: !existingOnly && process.env.TRELLIS_COMMUNITY_CREATION_TIMING !== '1' && !window.webContents.isOffscreen(), reducedMotion: !existingOnly }; // CHANGE
    fs.writeFileSync(path.join(output, 'community-creation-checks.json'), JSON.stringify(result, null, 2)); console.log('COMMUNITY_CREATION_SMOKE:', JSON.stringify({ ok: true, output })); // NEW
}; // NEW
