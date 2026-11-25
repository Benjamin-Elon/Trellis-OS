/** Verify community feedback through production Chromium, Settings, preload and native services. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
module.exports = async function communityCreation({ window, until, output }) { // NEW
    const run = source => window.webContents.executeJavaScript(source, true); // NEW
    const wait = (source, label) => until(() => run(source), label, 60000); // NEW
    async function projects() { // NEW
        await run('TrellisGardenHome.showProjects(smokeUi);void 0'); // NEW
        await wait("[...smokeUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].some(b=>b.textContent==='Create Garden Community'&&!b.disabled)", 'community creation controls'); // NEW
    } // NEW
    async function settings() { // NEW
        await wait("!!smokeUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-city]')", 'community first garden Settings'); // NEW
        await run('window.communitySettingsReadyAt=performance.now()'); // NEW
        await run(`(()=>{const dialog=smokeUi.dialog.container,search=dialog.querySelector('input[placeholder="Search city, country, or region"]'),units=dialog.querySelector('[data-trellis-quickstart=settings-units]');search.value='Buenos';search.dispatchEvent(new Event('input'));search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));window.communitySettingsSubmitAt=performance.now();dialog.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // NEW
    } // NEW
    async function create(name, diagramId) { // NEW
        await projects(); // NEW
        if (process.env.TRELLIS_COMMUNITY_CREATION_TIMING === '1') await run("window.communityCreationTimings=[];window.TrellisGardenHomeTiming=sample=>{if(sample.phase.startsWith('community-create:'))communityCreationTimings.push(sample);};void 0"); // CHANGE: the timing-hook function must not cross Electron's structured-clone boundary.
        if (diagramId !== '__new') await wait(`smokeUi.__trellisGardenHome.libraryProjects.some(g=>g.diagramId===${JSON.stringify(diagramId)}&&g.available&&g.canRename)`, 'existing garden administrator access'); // NEW
        await run(`(()=>{ // NEW
            const state=smokeUi.__trellisGardenHome; // NEW
            [...state.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Create Garden Community').click(); // NEW
            const form=state.actionPanel.querySelector('form'); // NEW
            form.querySelector('[aria-label="Community name"]').value=${JSON.stringify(name)}; // NEW
            const garden=form.querySelector('[aria-label="Garden project"]'); garden.value=${JSON.stringify(diagramId)}; garden.dispatchEvent(new Event('change')); // NEW
            if(garden.value!==${JSON.stringify(diagramId)})throw new Error('Requested garden is missing from the eligible selector'); // NEW
            form.querySelector('[aria-label="New garden name"]').value='First feedback garden'; // NEW
            window.communityFeedback=[]; window.communityFeedbackStarted=performance.now(); window.communityOutcomeAt=null; window.communityListAt=null; // NEW
            window.communityFeedbackObserver=new MutationObserver(()=>{ // NEW
                const form=document.querySelector('[data-quickstart-form="community-create"]'),spinner=form?.querySelector('.is-loading'); // NEW
                const atMs=performance.now()-communityFeedbackStarted,state=smokeUi.__trellisGardenHome; // NEW
                if(spinner&&!spinner.hidden)communityFeedback.push({atMs,text:form.querySelector('[aria-live]').textContent,disabled:[...form.querySelectorAll('input,select,textarea,button')].every(c=>c.disabled),decorative:spinner.getAttribute('aria-hidden'),animation:getComputedStyle(spinner,'::before').animationName,connected:form.isConnected}); // NEW
                if(communityOutcomeAt===null&&!form&&state.projectsStatus?.textContent==='Community created.')communityOutcomeAt=atMs; // NEW
                if(communityListAt===null&&state.communitiesRows?.textContent.includes(${JSON.stringify(name)}))communityListAt=atMs; // NEW
            }); // NEW
            communityFeedbackObserver.observe(document.body,{childList:true,subtree:true,attributes:true}); // NEW
            form.querySelector('[aria-label="Community name"]').focus(); // NEW
        })()`); // NEW
        await wait("document.querySelector('[aria-label=\"Home city\"]')?.options.length>1", 'community location catalog'); // NEW
        await run("(()=>{const home=document.querySelector('[aria-label=\"Home city\"]');home.selectedIndex=1;home.dispatchEvent(new Event('change'));document.querySelector('[aria-label=\"Community name\"]').focus();communityFeedbackStarted=performance.now();})()"); // CHANGE: restore focus after asynchronous catalog and library work.
        if (diagramId === '__new' && process.env.TRELLIS_COMMUNITY_CREATION_TIMING !== '1') { window.webContents.focus(); window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); } // CHANGE: retain keyboard smoke coverage outside the deterministic timing run.
        else await run("(()=>{const form=smokeUi.__trellisGardenHome.actionPanel.querySelector('form');if(!form.checkValidity())throw new Error('Invalid fixture fields: '+[...form.elements].filter(c=>c.validity&&!c.validity.valid).map(c=>c.getAttribute('aria-label')).join(', '));form.requestSubmit();})()"); // CHANGE: measure the normal native submit event without cross-process key timing.
        if (diagramId === '__new') await settings(); // NEW
        try { await wait(`(()=>{const state=smokeUi.__trellisGardenHome,status=state.actionPanel?.querySelector('[aria-live]');if(status?.style.color.includes('b91c1c'))throw new Error(status.textContent);return state.communities?.some(c=>c.name===${JSON.stringify(name)})&&!state.actionPanel?.isConnected;})()`, 'community creation outcome'); } // NEW
        catch (error) { console.error('COMMUNITY_FEEDBACK_FAILURE:', await run("({panel:smokeUi.__trellisGardenHome.actionPanel?.textContent,status:smokeUi.__trellisGardenHome.projectsStatus?.textContent,dialogs:smokeUi.dialogs.map(d=>d.container.textContent.slice(0,200)),samples:communityFeedback.slice(-2)})")); throw error; } // NEW
        if (process.env.TRELLIS_COMMUNITY_CREATION_TIMING === '1') { await wait("communityCreationTimings.some(sample=>sample.phase==='community-create:total')", 'community display timing'); console.log('COMMUNITY_CREATION_RENDER_TIMING:', JSON.stringify(await run('communityCreationTimings'))); } // NEW
        const samples = await run(`communityFeedbackObserver.disconnect();({samples:communityFeedback,notice:smokeUi.__trellisGardenHome.projectsStatus.textContent,firstFeedbackMs:communityFeedback[0]?.atMs,outcomeMs:communityOutcomeAt,listMs:communityListAt,settingsInputMs:${diagramId === '__new' ? 'communitySettingsSubmitAt-communitySettingsReadyAt' : '0'}})`); // NEW: existing-garden creation does not include its earlier private-garden Settings input.
        assert.ok(samples.samples.some(sample => sample.text === 'Creating your community…' && sample.disabled && sample.decorative === 'true' && sample.connected)); // NEW
        assert.equal(samples.notice, 'Community created.'); return samples; // NEW
    } // NEW
    await run("trellisGardenLibrary.cities().then(catalog => trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:'Creation Feedback',password:'isolated-community-feedback-password'}))"); // NEW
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
        existing = await create('Existing garden community', diagramId); assert.ok(existing.samples.some(sample => sample.animation === 'trellis-projects-loading')); // NEW
    } // NEW
    fs.writeFileSync(path.join(output, 'community-creation.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    const result = { ok: true, scenario: existingOnly ? 'existing' : 'new', newGarden: fresh, existingGarden: existing, keyboardSubmission: !existingOnly && process.env.TRELLIS_COMMUNITY_CREATION_TIMING !== '1', reducedMotion: !existingOnly }; // CHANGE
    fs.writeFileSync(path.join(output, 'community-creation-checks.json'), JSON.stringify(result, null, 2)); console.log('COMMUNITY_CREATION_SMOKE:', JSON.stringify({ ok: true, output })); // NEW
}; // NEW
