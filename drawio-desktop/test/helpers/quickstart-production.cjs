/** Production plugin loading, selection recovery, modal handoff, and narrow-window accessibility. */ // NEW
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fullImage } = require('./project-images.cjs'); // NEW

module.exports = async function quickstartProduction({ window, until, output }) { // NEW
    const run = expression => window.webContents.executeJavaScript(expression);
    const wait = async (expression, label) => { // CHANGE: report the guide and domain facts separately when a native handoff stalls.
        try { return await until(() => run(expression), label, 20000); } // NEW
        catch (error) { console.error('QUICKSTART_WAIT_STATE:', JSON.stringify(await run("(()=>{const graph=smokeUi.editor.graph,state=graph.__trellisQuickstart?.getState();return {stage:state?.progress.stage,section:state?.section,card:document.querySelector('.trellis-quickstart-card')?.innerText.slice(0,300),completion:state?.completion,selected:graph.getSelectionCells().map(cell=>cell.id),beds:Object.values(graph.model.cells).filter(cell=>cell.getAttribute?.('garden_bed')==='1').map(cell=>({id:cell.id,parent:cell.parent?.id,width:cell.geometry?.width,height:cell.geometry?.height})),guide:document.querySelector('.trellis-quickstart-card [aria-live]')?.textContent,dialog:smokeUi.dialog?.container?.innerText,bedControls:[...document.querySelectorAll('[data-trellis-quickstart=add-bed]')].map(node=>({visible:!!node.getClientRects().length,disabled:node.disabled,highlighted:node.classList.contains('trellis-quickstart-target')}))};})()").catch(() => null))); throw error; } // NEW
    }; // NEW
    const frames = () => run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
    assert.equal(await run('trellisIdentity.getSession().then(session => !!session?.identityId)'), true, 'The isolated startup fixture must authenticate before opening its first file.'); // CHANGE
    await run("TrellisGardenHome.showProjects(smokeUi,{focus:'create'})");
    await wait("!![...document.querySelectorAll('.trellis-projects-root button')].find(node=>node.textContent==='Create Garden Project'&&!node.disabled)", 'quickstart project creation control');
    await run(`(()=>{[...document.querySelectorAll('.trellis-projects-root button')].find(node=>node.textContent==='Create Garden Project').click();const form=smokeUi.__trellisGardenHome.creationForm;form.querySelector('input[aria-label="Project name"]').value='Quickstart garden';form.querySelector('.trellis-avatar-control').trellisAvatarStorageKey.write(${JSON.stringify(fullImage)});form.requestSubmit();})()`); // CHANGE: seed the existing image adapter with the shared native fixture before real project submission.
    for (let step = 0; step < 3; step++) { // NEW: exercise the current profile-consent and required-settings screens before testing the guide.
        const setup = await wait(`(()=>{const state=smokeUi.__trellisGardenHome,profile=document.querySelector('[data-quickstart-controls~="profile-save"]');if(profile&&!profile.disabled)return 'profile';const save=document.querySelector('[data-trellis-quickstart="settings-save"]');if(save&&!save.disabled)return 'settings';const ready=Object.values(smokeUi.editor.graph.model.cells).some(cell=>cell.value?.getAttribute?.('garden_module')==='1');if(!state.creating&&!ready&&state.creationForm?.lastElementChild?.textContent)throw Error('Project creation: '+state.creationForm.lastElementChild.textContent);return !state.creating&&ready?'ready':'';})()`, 'quickstart project setup'); // CHANGE
        if (setup === 'ready') break; // NEW
        if (setup === 'profile') await run(`document.querySelector('[data-quickstart-controls~="profile-save"]').click()`); // NEW
        else await run(`(async()=>{const city=document.querySelector('[data-trellis-quickstart="settings-city"]'),units=document.querySelector('[data-trellis-quickstart="settings-units"]');document.querySelector('.trellis-location-modes button:first-child').click();if(!city.value){const catalog=await trellisGardenLibrary.cities();city.value=String(catalog.cities[0].cityId);city.dispatchEvent(new Event('change',{bubbles:true}));if(!city.value)throw Error('Starter city catalog is not ready');}if(!units)throw Error('Starter garden units control is not available');units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-setup-next]').click();document.querySelector('[data-setup-next]').click();document.querySelector('[data-trellis-quickstart="settings-save"]').click();})()`); // CHANGE: use the shared native picker's value contract with an actual catalog ID.
    } // NEW
    await wait("!smokeUi.__trellisGardenHome.creating && !!smokeUi.editor.graph.__trellisQuickstart && Object.values(smokeUi.editor.graph.model.cells).some(cell=>cell.value?.getAttribute?.('garden_module')==='1')", 'production quickstart plugin and starter garden');
    await run(`(${require('./diagram-view.cjs')})(smokeUi.editor.graph)`);
    async function clickButton(selector, label) {
        const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(node => node.textContent.trim() === ${JSON.stringify(label)} && !node.disabled && node.getClientRects().length)`;
        await wait('!!' + find, label);
        await run(find + '.click()');
    }
    async function openIrrigationDesign() {
        await run("smokeUi.editor.graph.setSelectionCell(quickstartGarden);void 0");
        await wait("!![...document.querySelectorAll('[data-trellis-quickstart=irrigation]')].find(node => !node.disabled && node.getClientRects().length)", 'irrigation design control');
        await run("document.querySelector('[data-trellis-quickstart=irrigation]').click()");
    }
    if (process.env.TRELLIS_QUICKSTART_SURFACES === '1') {
        const url = await run("smokeUi.editor.graph.__trellisQuickstart.scriptUrl");
        assert.match(url, /\/plugins\/garden_planner_plugins\/Garden_Quickstart\.js$/);
        window.setSize(1920, 1080);
        await run("window.quickstartGarden=Object.values(smokeUi.editor.graph.model.cells).find(cell=>cell.value?.getAttribute?.('garden_module')==='1');smokeUi.hideDialog();smokeUi.editor.graph.setSelectionCell(quickstartGarden);void 0");
        async function verify(section) {
            await wait(`!!document.querySelector('[data-quickstart-surface="${section}"]') && smokeUi.editor.graph.__trellisQuickstart.getState().section === '${section}'`, section + ' automatic guide');
            assert.equal(await run(`document.querySelectorAll('[data-trellis-quickstart-help],button[title^="Help with "]').length`), 0);
            assert.equal(await run("document.querySelectorAll('.trellis-quickstart-card').length"), 0);
            assert.equal(await run("document.querySelectorAll('.trellis-quickstart-inline').length"), 1);
            assert.equal(await run(`!!document.querySelector('[data-quickstart-surface="${section}"] .trellis-quickstart-inline .tq-extra[hidden]')`), true);
            await frames();
            if (section === 'irrigation') {
                const bounds = await run(`(() => {
                    const box = selector => document.querySelector(selector).getBoundingClientRect();
                    return { toolbar: box('.trellis-garden-dashboard-toolbar-panel').bottom,
                        left: box('[data-quickstart-surface=irrigation]').left, hud: box('[data-quickstart-surface=irrigation]').top, guide: box('.trellis-quickstart-inline').top };
                })()`);
                assert.ok(bounds.left >= 0 && Math.min(bounds.hud, bounds.guide) >= bounds.toolbar, JSON.stringify(bounds));
            }
            fs.writeFileSync(path.join(output, section + '.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
        }
        await wait("!!document.querySelector('[data-trellis-quickstart=settings]:not(:disabled)')", 'native settings action');
        await run("document.querySelector('[data-trellis-quickstart=settings]').click()");
        await verify('settings');
        await run("document.querySelector('[data-trellis-quickstart=settings-save]').click()");
        await wait("!document.querySelector('[data-quickstart-surface=settings]')", 'settings close');
        await run("smokeUi.editor.graph.clearSelection();smokeUi.editor.graph.setSelectionCell(quickstartGarden);void 0");
        await frames();
        // Follow the editor's visible controls in a fresh garden. Close each editor without saving or sending.
        await clickButton('.trellis-garden-dashboard-toolbar button', 'Inventories ▾');
        await clickButton('[role=menu][aria-label=Inventories] button', 'Irrigation');
        await wait("!!document.querySelector('.trellis-irrigation-catalog-manager')", 'irrigation parts catalogue');
        assert.equal(await run("!!document.querySelector('[data-quickstart-surface=irrigation]')"), false);
        await clickButton('.trellis-irrigation-catalog-manager button', 'Close');
        await clickButton('.trellis-garden-module-label-controls ~ button', 'Task recipes');
        await clickButton('.trellis-task-recipes button', 'Close');
        await wait("!document.querySelector('.trellis-task-recipes')", 'recipe library close');
        await run("document.querySelector('[data-trellis-quickstart=member-hub]').click()");
        await clickButton('.trellis-member-hub button', 'Share selected areas');
        await clickButton('.trellis-garden-share-dialog button', 'Cancel');
        assert.equal(await run('smokeUi.editor.graph.getSelectionCell() === quickstartGarden'), true);
        await wait("!![...document.querySelectorAll('[data-trellis-quickstart=add-bed]')].find(n=>!n.disabled && n.getClientRects().length)", 'native bed action');
        await run("[...document.querySelectorAll('[data-trellis-quickstart=add-bed]')].find(n=>!n.disabled && n.getClientRects().length).click()");
        await wait("Object.values(smokeUi.editor.graph.model.cells).some(cell=>cell.getAttribute?.('garden_bed')==='1')", 'native bed created');
        await openIrrigationDesign();
        await frames();
        await verify('irrigation');
        await run("document.querySelector('[data-quickstart-surface=irrigation] [data-trellis-quickstart=mode-close]').click()");
        await wait("!document.querySelector('[data-quickstart-surface=irrigation]')", 'irrigation close');
        await run("window.dispatchEvent(new CustomEvent('usl:planYearRequested',{detail:{moduleCellId:quickstartGarden.id,year:smokeUi.editor.graph.__trellisQuickstart.capture().year}}))");
        await verify('plan');
        await run("document.querySelector('.trellis-quickstart-inline .tq-toggle').click()");
        await until(() => run("!!document.querySelector('[data-trellis-quickstart=plan-add-crops]') && !document.querySelector('[data-trellis-quickstart=plan-add-crops]').disabled"), 'year planner catalog loaded', 60000); // CHANGE
        await run("document.querySelector('[data-trellis-quickstart=plan-add-crops]').click()"); // CHANGE
        await wait("!!document.querySelector('[data-quickstart-surface=crop-picker] .trellis-quickstart-inline')", 'nested crop picker tip');
        assert.equal(await run("document.querySelectorAll('.trellis-quickstart-inline').length"), 1);
        await run("smokeUi.actions.get('trellisQuickstart').funct()");
        await frames();
        assert.equal(await run("document.querySelectorAll('.trellis-quickstart-card').length"), 1);
        assert.ok(await run("!!smokeUi.editor.graph.__trellisQuickstart.getCompanion(document.querySelector('[data-quickstart-surface=crop-picker]'))"));
        await run("document.querySelector('[data-quickstart-surface=crop-picker] .yp-picker-head button').click()"); // CHANGE
        await wait("!document.querySelector('[data-quickstart-surface=crop-picker]')", 'nested picker closed'); // CHANGE
        await wait("!!document.querySelector('[data-quickstart-surface=plan]') && !!smokeUi.editor.graph.__trellisQuickstart.getCompanion(document.querySelector('[data-quickstart-surface=plan]'))", 'manual Help returns to the planner');
        await clickButton('[data-quickstart-surface=plan] .yp-header-main button', 'Close');
        await wait("!document.querySelector('[data-quickstart-surface=plan],.trellis-quickstart-card') && !!document.querySelector('.trellis-garden-dashboard-toolbar-panel .trellis-quickstart-inline')", 'dashboard tip restored after the planner closes');
        // Finish the test garden's pending bed save before the isolated editor shuts down.
        await run("new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject))");
        return { url, settings: true, catalogue: true, recipes: true, share: true, irrigation: true, plan: true, nestedPicker: true };
    }
    await run("(()=>{window.quickstartGarden=Object.values(smokeUi.editor.graph.model.cells).find(cell=>cell.value?.getAttribute?.('garden_module')==='1');smokeUi.hideDialog();smokeUi.editor.graph.clearSelection();})()");
    await frames();
    await run("smokeUi.actions.get('trellisQuickstart').funct()");
    await clickButton('.trellis-quickstart-card button', 'Start / Resume full walkthrough');
    async function chooseStage(stage) {
        const control = `document.querySelector('[data-quickstart-focus="${stage}"]')`;
        await wait('!!' + control, stage + ' in walkthrough details');
        await run("document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;" + control + ".click()");
    }
    await chooseStage('layout');
    await wait("document.querySelector('.trellis-quickstart-card')?.textContent.includes('to show its layout controls')", 'explicit garden selection prompt');
    assert.equal(await run('smokeUi.editor.graph.getSelectionCount()'), 0);
    await run('smokeUi.editor.graph.setSelectionCell(quickstartGarden)');
    await wait("document.querySelector('.trellis-quickstart-card')?.textContent.includes('Choose Add Garden Bed')", 'saved starter settings expose layout guidance'); // CHANGE

    const dragBefore = await run("(()=>{const handle=document.querySelector('[data-trellis-quickstart-drag-handle]'),box=handle.closest('section').getBoundingClientRect(),grip=handle.getBoundingClientRect(),graph=smokeUi.editor.graph;return {left:box.left,top:box.top,x:Math.round(grip.left+grip.width/2),y:Math.round(grip.top+grip.height/2),xml:mxUtils.getXml(new mxCodec().encode(graph.model)),selection:graph.getSelectionCells().map(cell=>cell.id),handleWidth:grip.width,icon:handle.querySelector('img').src};})()"); // NEW
    assert.equal(dragBefore.handleWidth, 18); assert.equal(dragBefore.icon, await run('Editor.moveImage')); // NEW
    window.webContents.sendInputEvent({ type: 'mouseDown', x: dragBefore.x, y: dragBefore.y, button: 'left', clickCount: 1 }); await frames(); // NEW
    window.webContents.sendInputEvent({ type: 'mouseMove', x: dragBefore.x + 60, y: dragBefore.y + 45, button: 'left' }); await frames(); // NEW
    await run('smokeUi.editor.graph.__trellisQuickstart.refresh()'); await frames(); // NEW: a render during dragging must not override movement.
    window.webContents.sendInputEvent({ type: 'mouseUp', x: dragBefore.x + 60, y: dragBefore.y + 45, button: 'left', clickCount: 1 }); await frames(); // NEW
    await wait("!document.querySelector('.trellis-quickstart-dragging')", 'mouse drag release'); // NEW
    await run('smokeUi.editor.graph.__trellisQuickstart.refresh()'); await frames(); // NEW
    const dragAfter = await run("(()=>{const box=document.querySelector('.trellis-quickstart-card').getBoundingClientRect(),graph=smokeUi.editor.graph;return {left:box.left,top:box.top,xml:mxUtils.getXml(new mxCodec().encode(graph.model)),selection:graph.getSelectionCells().map(cell=>cell.id),saved:graph.__trellisQuickstart.getState().preferences.position};})()"); // NEW
    assert.ok(Math.abs(dragAfter.left - dragBefore.left - 60) <= 1 && Math.abs(dragAfter.top - dragBefore.top - 45) <= 1, JSON.stringify({ dragBefore: { left: dragBefore.left, top: dragBefore.top }, dragAfter })); // NEW
    assert.equal(dragAfter.xml, dragBefore.xml); assert.deepEqual(dragAfter.selection, dragBefore.selection); // NEW
    assert.deepEqual(dragAfter.saved, { x: dragAfter.left, y: dragAfter.top }); // NEW
    fs.writeFileSync(path.join(output, 'quickstart-drag.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    const position = await run("(()=>{const node=document.querySelector('[data-trellis-quickstart-drag-handle]');const before=node.closest('section').getBoundingClientRect().left;node.focus();node.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));const box=node.closest('section').getBoundingClientRect();return {before,left:box.left,right:box.right,width:innerWidth};})()"); // NEW
    assert.ok(position.left > position.before && position.right <= position.width, JSON.stringify(position)); // NEW: verify movement, not only containment.
    window.setSize(460, 720);
    await wait("innerWidth<=460", 'narrow quickstart viewport');
    const narrow = await run("(()=>{const node=document.querySelector('.trellis-quickstart-card'),box=node.getBoundingClientRect();return {left:box.left,right:box.right,width:innerWidth,overflow:node.scrollWidth>node.clientWidth+1};})()");
    assert.ok(narrow.left >= 0 && narrow.right <= narrow.width + 1 && !narrow.overflow, JSON.stringify(narrow));
    fs.writeFileSync(path.join(output, 'quickstart-narrow.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    window.setSize(1100, 850);
    await wait('innerWidth>=1000', 'restored quickstart viewport'); await frames(); // NEW

    window.setSize(1920, 1080); await wait('innerWidth>=1800', 'wide companion viewport'); // CHANGE
    await run("document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;document.querySelector('[data-quickstart-focus=settings]').click();document.querySelector('[data-trellis-quickstart=settings]').click()"); // CHANGE
    await wait("!!smokeUi.dialog && !!smokeUi.editor.graph.__trellisQuickstart.getCompanion(smokeUi.dialog.container)", 'settings companion ownership'); // CHANGE
    const settingsCompanion = await run("(()=>{const card=document.querySelector('.trellis-quickstart-card'),box=card.getBoundingClientRect(),dialog=smokeUi.dialog.container.getBoundingClientRect(),handle=card.querySelector('[data-trellis-quickstart-drag-handle]');return {width:box.width,beside:box.left>=dialog.right+11||box.right<=dialog.left-11,visible:!handle.hidden,body:card.parentNode===document.body};})()"); // CHANGE
    assert.deepEqual(settingsCompanion, { width: 310, beside: true, visible: true, body: true }); // CHANGE
    fs.writeFileSync(path.join(output, 'quickstart-settings-companion.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
    await run("(()=>{const units=document.querySelector('[data-trellis-quickstart=settings-units]');units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-trellis-quickstart=settings-save]').click();})()"); // CHANGE: initialize the real garden references through the normal settings commit before opening its planner.
    await wait('!smokeUi.dialog', 'reviewed settings close');
    // A saved garden is ready for layout. Saving alone does not finish the personal settings lesson.
    await chooseStage('layout');
    await wait("smokeUi.editor.graph.__trellisQuickstart.getState().progress.stage==='layout'", 'reviewed garden returns to layout');
    await run('smokeUi.editor.graph.clearSelection();smokeUi.editor.graph.setSelectionCell(quickstartGarden)'); await frames(); // NEW: restore the native garden toolbar after the Settings owner closes.
    await wait("!!document.querySelector('[data-trellis-quickstart=add-bed].trellis-quickstart-target:not(:disabled)')", 'current native bed action'); // NEW: retained hidden toolbar nodes are not actionable controls.
    await run("document.querySelector('[data-trellis-quickstart=add-bed].trellis-quickstart-target:not(:disabled)').click()"); // CHANGE
    await wait("smokeUi.editor.graph.__trellisQuickstart.getState().completion.layout", 'bed completes layout');
    // A newly selected bed can temporarily open its own succession guide. Return to the garden for design.
    await run("smokeUi.editor.graph.setSelectionCell(quickstartGarden);void 0");
    await wait("smokeUi.editor.graph.__trellisQuickstart.getState().progress.stage==='irrigation'", 'bed creation automatically advances to irrigation');
    await wait("!!document.querySelector('[data-trellis-quickstart=irrigation].trellis-quickstart-target')", 'walkthrough highlights irrigation design');
    await openIrrigationDesign();
    await wait("!!document.querySelector('[data-trellis-quickstart=irrigation-source]')", 'irrigation source action'); // NEW
    await run("document.querySelector('[data-trellis-quickstart=irrigation-source]').click()"); // NEW
    await wait("!!document.querySelector('[data-quickstart-form=source-create] [data-trellis-quickstart=source-label].trellis-quickstart-target')", 'source identity group'); // NEW
    await run("[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Next').click()"); // NEW
    await wait("!!document.querySelector('[data-trellis-quickstart=source-flow].trellis-quickstart-target') && !!document.querySelector('[data-trellis-quickstart=source-pressure].trellis-quickstart-target')", 'source supply group'); // NEW
    await run("document.querySelector('[data-quickstart-surface=irrigation] [data-trellis-quickstart=mode-close]').click()"); // NEW
    await wait("!document.querySelector('[data-quickstart-surface=irrigation]')", 'irrigation native exit'); // NEW
    await run("[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Skip for now').click()"); // NEW
    await wait("smokeUi.editor.graph.__trellisQuickstart.getState().progress.stage==='plan'", 'skipping irrigation automatically advances to planning'); // NEW // CHANGE
    await run("document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;document.querySelector('[data-quickstart-focus=plan]').click();window.dispatchEvent(new CustomEvent('usl:planYearRequested',{detail:{moduleCellId:quickstartGarden.id,year:smokeUi.editor.graph.__trellisQuickstart.capture().year}}))"); // CHANGE
    await wait("!!document.querySelector('[data-quickstart-surface=plan]') && !!smokeUi.editor.graph.__trellisQuickstart.getCompanion(document.querySelector('[data-quickstart-surface=plan]'))", 'year planner companion').catch(async error => { console.error('PLANNER_COMPANION_STATE:', JSON.stringify(await run("({gardenExists:!!smokeUi.editor.graph.model.getCell(quickstartGarden.id),handler:!!window.__uslYearPlannerGlobal?.planYearRequestedHandler,surfaces:[...document.querySelectorAll('[data-quickstart-surface]')].map(node=>node.dataset.quickstartSurface),dialog:smokeUi.dialog?.container?.textContent.slice(0,600)})"))); throw error; }); // CHANGE
    await wait("document.querySelector('.trellis-quickstart-card')?.textContent.includes('Step 1 of 8')", 'grouped planner guide'); // NEW
    const plannerPosition = await run("(()=>{const box=document.querySelector('.trellis-quickstart-card').getBoundingClientRect();return {x:box.left,bottom:innerHeight-box.bottom};})()"); assert.ok(Math.abs(plannerPosition.x-16)<=1&&Math.abs(plannerPosition.bottom-16)<=1, JSON.stringify(plannerPosition)); // NEW
    for (let step = 2; step <= 8; step++) { await run("[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Next').click()"); await wait(`document.querySelector('.trellis-quickstart-card')?.textContent.includes('Step ${step} of 8')`, 'planner group ' + step); } // NEW
    for (let step = 7; step >= 1; step--) { await run("[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Back').click()"); await wait(`document.querySelector('.trellis-quickstart-card')?.textContent.includes('Step ${step} of 8')`, 'planner previous group ' + step); } // NEW
    assert.equal(await run("!!document.querySelector('[data-quickstart-focus=read-aloud]')&&!document.querySelector('[data-quickstart-focus=read-aloud]').checked"), true); // NEW
    fs.writeFileSync(path.join(output, 'quickstart-plan-companion.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
    await until(() => run("!!document.querySelector('[data-trellis-quickstart=plan-add-crops]') && !document.querySelector('[data-trellis-quickstart=plan-add-crops]').disabled"), 'year planner catalog loaded', 60000); // CHANGE
    await run("document.querySelector('[data-trellis-quickstart=plan-add-crops]').click()"); // CHANGE
    await wait("!!document.querySelector('[data-quickstart-surface=crop-picker]') && !!smokeUi.editor.graph.__trellisQuickstart.getCompanion(document.querySelector('[data-quickstart-surface=crop-picker]'))", 'nested crop picker companion'); // CHANGE
    assert.equal(await run("document.querySelector('.trellis-quickstart-card').getBoundingClientRect().width"), 310); // CHANGE
    fs.writeFileSync(path.join(output, 'quickstart-picker-companion.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
    await run("document.querySelector('[data-quickstart-surface=crop-picker] .yp-picker-head button').click()"); // CHANGE
    await wait("!document.querySelector('[data-quickstart-surface=crop-picker]')", 'nested picker closed'); // CHANGE
    await wait("document.querySelector('.trellis-quickstart-card')?.textContent.includes('Step 1 of 8')", 'cancel restores grouped planner guidance'); // NEW
    await run("[...document.querySelector('[data-quickstart-surface=plan]').querySelectorAll('button')].find(node=>node.textContent==='Close').click()"); // CHANGE
    await wait("!document.querySelector('[data-quickstart-surface=plan]')", 'year planner closed'); // CHANGE
    await wait("!!document.querySelector('[data-quickstart-disclosure=walkthrough-details]')", 'canvas guide after planner'); // NEW: native close schedules the canvas companion on the next render.
    await run("(()=>{document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;const journey=document.querySelector('[data-quickstart-focus=\"select:Journey\"]');journey.value='invitee';journey.dispatchEvent(new Event('change'));smokeUi.editor.graph.clearSelection()})()"); // CHANGE
    // This private project has no accepted invitation. Use the checklist to preview orientation.
    await wait("smokeUi.editor.graph.__trellisQuickstart.getState().progress.stage==='access'", 'invitee starts at project access');
    await chooseStage('orientation');
    await wait("smokeUi.editor.graph.__trellisQuickstart.getState().progress.stage==='orientation'", 'garden orientation');
    await run('smokeUi.editor.graph.setSelectionCell(quickstartGarden)'); // NEW
    await wait("!!document.querySelector('[data-trellis-quickstart=add-bed]')?.getClientRects().length", 'selected garden controls');
    assert.equal(await run("smokeUi.editor.graph.__trellisQuickstart.getState().completion.orientation"), false, 'A preview cannot earn invitee credit without joining.');
    await chooseStage('view-plan');
    await clickButton('.trellis-quickstart-card button', 'Continue without a year plan');
    await wait("smokeUi.editor.graph.__trellisQuickstart.getState().progress.stage==='view-plantings'", 'invitee can acknowledge the missing plan'); // NEW
    await run("(()=>{document.querySelector('[data-quickstart-disclosure=walkthrough-details]').open=true;const journey=document.querySelector('[data-quickstart-focus=\"select:Journey\"]');journey.value='creator';journey.dispatchEvent(new Event('change'))})()"); // CHANGE
    await chooseStage('community');
    window.setSize(1100, 850); await wait('innerWidth<1200', 'Projects viewport'); // CHANGE

    await run("TrellisGardenHome.showProjects(smokeUi,{highlight:'community-sharing',diagramId:smokeUi.editor.graph.__trellisQuickstart.capture().diagramId})");
    await wait("!!smokeUi.editor.graph.__trellisQuickstart.getCompanion(document.querySelector('.trellis-projects-root')) && !!document.querySelector('[data-trellis-quickstart=community-sharing]')", 'highlighted Projects handoff'); // CHANGE
    assert.equal(await run("document.querySelector('[data-trellis-quickstart-drag-handle]').hidden"), false); // CHANGE
    await run("[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Create a community').click()");
    await wait("document.querySelector('[data-trellis-quickstart=community-sharing]')?.textContent==='Garden community'", 'community creation target');
    await run("document.querySelector('[data-trellis-quickstart=community-sharing]').click()");
    const community = await run("(()=>{const form=smokeUi.__trellisGardenHome.actionPanel.querySelector('form');return {selected:form.querySelector('select').value,expected:smokeUi.editor.graph.__trellisQuickstart.capture().diagramId};})()");
    assert.equal(community.selected, community.expected);
    await wait("!!document.querySelector('[data-trellis-quickstart=community-name].trellis-quickstart-target') && !!document.querySelector('[data-trellis-quickstart=community-description].trellis-quickstart-target')", 'community identity group'); // NEW
    await run("[...document.querySelectorAll('.trellis-quickstart-card button')].find(node=>node.textContent==='Next').click()"); // NEW
    await wait("!!document.querySelector('[data-trellis-quickstart=community-garden].trellis-quickstart-target') && !!document.querySelector('[data-trellis-quickstart=community-gardenDescription].trellis-quickstart-target')", 'community project group');
    // Preselection can leave a private project unavailable. Quickstart only highlights actionable controls.
    assert.equal(await run(`(() => {
        const submit = document.querySelector('[data-trellis-quickstart=community-submit]');
        return submit.classList.contains('trellis-quickstart-target') === !submit.disabled;
    })()`), true);
    await run("(()=>{const input=document.querySelector('input[aria-label=\"Community name\"]');input.value='Unsent smoke draft';input.focus();TrellisGardenHome.showProjects(smokeUi,{highlight:'community-sharing',diagramId:smokeUi.editor.graph.__trellisQuickstart.capture().diagramId,communityPath:'existing'});})()");
    assert.equal(await run("document.querySelector('input[aria-label=\"Community name\"]').value"), 'Unsent smoke draft');
    assert.equal(await run("document.activeElement.getAttribute('aria-label')"), 'Community name');
    fs.writeFileSync(path.join(output, 'quickstart-projects.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
    await run('smokeUi.hideDialog()');
    await wait("!!document.querySelector('[data-quickstart-focus=layout]')", 'guide returns to diagram'); // CHANGE: the card stays under body in both modes.
    assert.equal(await run("document.querySelector('[data-trellis-quickstart-drag-handle]').hidden"), false); // NEW
    const savedPosition = await run('smokeUi.editor.graph.__trellisQuickstart.getState().preferences.position'); // NEW

    await run("(async()=>{smokeUi.editor.graph.__trellisQuickstart.close();await new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject));await TrellisGardenHome.openPath(smokeUi,smokeUi.getCurrentFile().fileObject.path);})()");
    await wait("!!document.querySelector('.trellis-garden-dashboard-toolbar-panel .trellis-quickstart-inline')", 'dashboard tip on actual diagram reopen');
    assert.deepEqual(await run('smokeUi.editor.graph.__trellisQuickstart.getState().preferences.position'), savedPosition);
    await run("document.querySelector('.trellis-quickstart-inline .tq-hide').click()");
    await run("TrellisGardenHome.openPath(smokeUi,smokeUi.getCurrentFile().fileObject.path)");
    assert.equal(await run('smokeUi.editor.graph.__trellisQuickstart.getState().offering'), false);
    await run("smokeUi.actions.get('trellisQuickstart').funct()");
    await wait("!!document.querySelector('.trellis-quickstart-card')", 'manual launch after suppression');
    await clickButton('.trellis-quickstart-card button', 'Start / Resume full walkthrough');
    assert.deepEqual(await run("(()=>{const box=document.querySelector('.trellis-quickstart-card').getBoundingClientRect();return {x:box.left,y:box.top};})()"), savedPosition);
    return { pluginLoaded: true, selectionRecovery: true, mouseDrag: true, graphUnchanged: true, positionRestored: true, narrow, keyboardMove: true, settingsCompanion, plannerCompanion: true, nestedPickerCompanion: true, automaticHandoffs: true, inviteeOrientation: true, irrigationGroups: true, communityGroups: true, projectPreselection: true, draftRetained: true, repeatedOffer: true, suppression: true, manualReopen: true }; // CHANGE
};
