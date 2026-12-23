/** Exercise library photos, real accepted edits, and both layouts in shipped Chromium. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
module.exports = async function libraryLayout({ window, until, output, app }) { // NEW
    const { fullImage, thumbnailImage } = require('./project-images.cjs'); // NEW
    const run = source => window.webContents.executeJavaScript(source, true); // CHANGE
    const wait = async (source, label) => { fs.writeFileSync(path.join(output, 'library-layout-stage.json'), JSON.stringify({ stage: label })); try { return await until(() => run(source), label, 30000); } catch (error) { fs.writeFileSync(path.join(output, 'library-layout-failure.html'), await run('document.documentElement.outerHTML')); throw error; } }; // NEW: preserve the exact production surface if a readiness check fails.
    const capture = async name => { await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); await new Promise(resolve => setTimeout(resolve, 150)); fs.writeFileSync(path.join(output, name), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); }; // CHANGE: let the hidden compositor present the observed layout before saving the reference.
    const { testLicense } = await import('./home-city.mjs'); // NEW
    const folder = path.join(app.getPath('documents'), 'Trellis', 'Local Garden Projects'); fs.mkdirSync(folder, { recursive: true }); // NEW
    const names = ['Kitchen Garden', 'Backyard Orchard', 'North-facing Pollinator and Herb Garden', 'Courtyard Garden', 'Raised Bed Plan', 'School Teaching Garden']; // NEW
    assert.ok((await run('trellisIdentity.getSession()'))?.identityId); // CHANGE: the common production host already completed real identity licensing before startup.
    await wait(`TrellisIdentityGate.isReady(smokeUi)||[...document.querySelectorAll('.trellis-identity-gate button')].some(button=>button.textContent==='Connect existing identity')`, 'startup account controls'); // NEW
    await run(`if(!TrellisIdentityGate.isReady(smokeUi)){[...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Connect existing identity').click();[...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Back to log in').click();}void 0;`); // NEW: normal login navigation refreshes the account created by this fixture's IPC call.
    await wait(`TrellisIdentityGate.isReady(smokeUi)`, 'identity login and licensing readiness'); // NEW
    window.setSize(1360, 980); await run(`smokeUi.hideDialog();TrellisGardenHome.showProjects(smokeUi,{focus:'open'});void 0;`); // NEW
    const paginated = await run('TrellisSyncContract.community>=3&&!!trellisGardenCommunities.browse');
    async function waitForEmpty(kind) {
        await wait(`!!smokeUi.__trellisGardenHome.${kind}Rows.querySelector('.trellis-library-empty-action')`, 'empty ' + kind + ' garden controls');
    }
    await waitForEmpty('all');
    assert.equal(await run('smokeUi.__trellisGardenHome.folderControls.hidden'), true);
    const placement = await run(`(()=>{
        const action=smokeUi.__trellisGardenHome.allRows.querySelector('.trellis-library-empty-action'), text=document.createRange();
        text.selectNodeContents(action.closest('.trellis-library-empty').firstChild);
        return { add:action.classList.contains('trellis-button-add'), outlined:parseFloat(getComputedStyle(action).borderTopWidth)>0,
            below:action.getBoundingClientRect().top>text.getBoundingClientRect().bottom };
    })()`);
    assert.deepEqual(placement, { add:true, outlined:true, below:true });
    await capture(paginated ? 'library-empty-paginated.png' : 'library-empty.png');
    {
        const protocol = window.webContents.debugger, attached = protocol.isAttached(); if (!attached) protocol.attach('1.3'); await protocol.sendCommand('Emulation.setFocusEmulationEnabled', { enabled:true }); window.webContents.focus(); // NEW: hidden Chromium needs an active page for native key defaults; the OS window remains hidden.
        /** Native key events verify button defaults in shipped Chromium. */
        async function press(keyCode) { // NEW
            window.webContents.sendInputEvent({ type:'keyDown', keyCode }); // NEW
            if (keyCode === 'Enter' || keyCode === 'Space') window.webContents.sendInputEvent({ type:'char', keyCode:keyCode === 'Enter' ? '\r' : ' ' }); // NEW: include the Windows character event that activates native controls.
            window.webContents.sendInputEvent({ type:'keyUp', keyCode }); // NEW
        } // NEW
        for (const [kind, key] of [['all','Enter'],['private','Space'],['shared','Enter']]) {
            await run(`smokeUi.__trellisGardenHome.setProjectView('${kind}');void 0;`);
            await waitForEmpty(kind);
            await run(`smokeUi.__trellisGardenHome.${kind}Rows.querySelector('.trellis-library-empty-action').focus();void 0;`); await press(key);
            await wait(`smokeUi.__trellisGardenHome.activeLibraryDetail?.getAttribute('aria-label')==='Create Garden Project'`, kind + ' inline action activated by ' + key);
            await run(`[...smokeUi.__trellisGardenHome.creationForm.querySelectorAll('button')].find(button=>button.textContent==='Cancel').click();void 0;`); // NEW
            assert.equal(await run(`document.activeElement===smokeUi.__trellisGardenHome.${kind}Rows.querySelector('.trellis-library-empty-action')`), true);
        } // NEW
        if (!attached) protocol.detach();
    } // NEW
    window.setSize(500, 680); // NEW
    for (const layout of ['cards','list']) { // NEW
        await run(`(()=>{const state=smokeUi.__trellisGardenHome;state.setProjectView('all');state.layoutControls[${layout === 'cards' ? 0 : 1}].click();})()`); // NEW
        await waitForEmpty('all');
        assert.equal(await run(`(()=>{const state=smokeUi.__trellisGardenHome;return state.projectsRoot.scrollWidth<=state.projectsRoot.clientWidth+1&&state.projectsBody.scrollWidth<=state.projectsBody.clientWidth+1;})()`),true,'empty garden controls fit narrow '+layout);
        await capture('library-empty-'+layout+'-narrow.png'); // NEW
    } // NEW
    window.setSize(1360, 980); await run(`smokeUi.hideDialog();void 0;`); // NEW
    for (const [index, name] of names.entries()) { // CHANGE: populate the same photo/layout fixture after verifying its empty-state actions.
        const color = ['#88b96d', '#b9d694', '#d9bc75'][index % 3], beds = Array.from({ length: 8 }, (_, bed) => '<mxCell id="bed' + bed + '" value="' + (bed % 2 ? 'Herbs' : 'Vegetables') + '" parent="garden" vertex="1" style="rounded=1;fillColor=' + color + ';strokeColor=#65834e;fontSize=10"><mxGeometry x="' + (40 + bed % 4 * 120) + '" y="' + (45 + Math.floor(bed / 4) * 100) + '" width="95" height="70" as="geometry"/></mxCell>').join(''); // NEW
        fs.writeFileSync(path.join(folder, name + '.drawio'), '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="garden" label="' + name + '" garden_module="1"><mxCell parent="1" vertex="1" style="swimlane;startSize=25;fillColor=#f4eddb;strokeColor=#8c7a65"><mxGeometry width="550" height="300" as="geometry"/></mxCell></object>' + beds + '</root></mxGraphModel>'); // NEW
    } // NEW
    await run(`(()=>{const photo=${JSON.stringify(fullImage)},source=document.createElement('canvas');source.width=1024;source.height=640;const c=source.getContext('2d');c.fillStyle='#508040';c.fillRect(0,0,1024,640);c.fillStyle='#c94b40';c.fillRect(0,0,512,640);c.fillStyle='#f5d96b';c.fillRect(440,240,144,160);photo.editing.sourceDataUrl=source.toDataURL('image/png');return trellisGardenLibrary.create({name:'Managed photo garden',fullImage:photo}).then(garden=>{window.photoGarden=garden;return true;});})()`); // NEW
    /** Check remembered presentation before a scope change or toggle can repair a missing initial layout. */ // NEW
    for (const width of [1360, 500]) { // NEW
        window.setSize(width, width === 500 ? 680 : 980); // NEW
        for (const layout of ['cards', 'list']) { // NEW
            const initial = await run(`(async()=>{smokeUi.hideDialog();const state=smokeUi.__trellisGardenHome;state.session=await trellisIdentity.getSession();const scope=state.session.identityId;state.projectLayouts?.delete(scope);localStorage.setItem('trellis.gardenProjects.layout.v1.'+scope,${JSON.stringify(layout)});TrellisGardenHome.showProjects(smokeUi,{focus:'open'});return {layout:state.projectsRoot.dataset.projectLayout,pressed:state.layoutControls[${layout === 'cards' ? 0 : 1}].getAttribute('aria-pressed'),toolbar:state.libraryToolbar.parentElement===state.projectSections[state.projectTab].querySelector('.trellis-library-browse-header'),folderHidden:state.folderControls.hidden};})()`); // NEW
            assert.deepEqual(initial, { layout, pressed: 'true', toolbar: true, folderHidden: true }); // NEW
            // Reopening can briefly expose rows from the previous view before the directory refresh.
            // Observe a painted row and measure it in the same renderer turn.
            const geometry = await wait(`(async()=>{
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                const state=smokeUi.__trellisGardenHome;
                const row=state[state.projectTab+'Rows'].querySelector('.trellis-library-project');
                const preview=row?.querySelector('.trellis-project-image-${layout === "cards" ? "full" : "thumbnail"} :is(.trellis-project-image-frame,.trellis-avatar-wrap)')?.getBoundingClientRect();
                if (!preview?.height) return false;
                if (row.querySelector('.trellis-project-role')?.textContent!=='Project Owner') return false;
                const { filter, sort } = state.browseControls;
                if (filter.value!=='all'||sort.value!=='access'||!filter.offsetWidth||!sort.offsetWidth) return false;
                const toolbar=state.libraryToolbar.getBoundingClientRect(), body=state.projectsBody.getBoundingClientRect();
                return {cardWidth:row.getBoundingClientRect().width,previewRatio:preview.width/preview.height,
                    toolbarVisible:toolbar.width>0&&toolbar.height>0&&toolbar.top>=body.top-1&&toolbar.bottom<=body.bottom+1,
                    overflow:state.projectsRoot.scrollWidth>state.projectsRoot.clientWidth+1||state.projectsBody.scrollWidth>state.projectsBody.clientWidth+1};
            })()`, 'initial '+layout+' rows at '+width);
            if (layout === 'cards') { assert.ok(geometry.cardWidth>0&&geometry.cardWidth<=341, 'initial card width: '+geometry.cardWidth); assert.ok(Math.abs(geometry.previewRatio-16/9)<.06); } // NEW
            assert.equal(geometry.toolbarVisible, true); assert.equal(geometry.overflow, false); await capture('library-initial-'+layout+'-'+width+'.png'); // NEW
        } // NEW
    } // NEW
    window.setSize(1360, 980); await run(`smokeUi.hideDialog();TrellisGardenHome.showProjects(smokeUi,{focus:'open'});void 0;`); // CHANGE: existing crop checks continue after initial-open geometry has been verified.
    await run(`smokeUi.__trellisGardenHome.setProjectView('private');void 0;`); // CHANGE: cards belong to the selected category; All gardens now owns the initial rows.
    await wait(`smokeUi.__trellisGardenHome.privateRows?.querySelectorAll('.trellis-library-project').length===${paginated ? 1 : 7}`, 'managed photo garden and legacy local entries where supported'); // CHANGE: standalone diagrams are outside garden categories in the paginated directory.
    await wait(`!!smokeUi.__trellisGardenHome.privateRows.querySelector('.trellis-project-image-full img')`, 'saved project cover'); // NEW
    if (paginated) {
        await run(`(() => {
            const state = smokeUi.__trellisGardenHome, { filter } = state.browseControls;
            filter.focus();
            filter.value = 'visitor';
            filter.dispatchEvent(new Event('change'));
            state.searchControl.value = 'Managed photo';
            state.searchControl.dispatchEvent(new Event('input'));
        })()`);
        await wait(`!smokeUi.__trellisGardenHome.browseControls.offer.hidden`, 'extra match outside the selected role');
        await run(`smokeUi.__trellisGardenHome.browseControls.offer.click();void 0;`);
        await wait(`smokeUi.__trellisGardenHome.privateRows.querySelector('.trellis-project-role')?.textContent==='Project Owner'`, 'revealed role');
        assert.equal(await run(`smokeUi.__trellisGardenHome.browseControls.filter.value`), 'visitor');
        await run(`(() => {
            const state = smokeUi.__trellisGardenHome, { filter } = state.browseControls;
            state.searchControl.value = '';
            state.searchControl.dispatchEvent(new Event('input'));
            filter.value = 'all';
            filter.dispatchEvent(new Event('change'));
        })()`);
        await wait(`!!smokeUi.__trellisGardenHome.privateRows.querySelector('.trellis-project-image-full img')`, 'return to all projects');
    }
    await require('./library-actions-native.cjs')({ window, run, capture: () => capture('library-actions-first-frame.png') }); // NEW: verify first visibility and movement against the running production library.
    if (await run('typeof trellisJournal!=="undefined"')) { await require('./journal-library-production.cjs')({ window, run, wait, capture }); return; } // Exercise both inline and journal editors.
    await run(`window.selectPhotoRow=()=>{const state=smokeUi.__trellisGardenHome;state.setProjectView('private');window.photoRow=[...state.privateRows.querySelectorAll('.trellis-library-project')].find(row=>row.textContent.includes('Managed photo garden'));};smokeUi.__trellisGardenHome.layoutControls[0].click();selectPhotoRow();photoRow.scrollIntoView({block:'nearest'});window.coverBefore=photoRow.querySelector('.trellis-avatar-control').getBoundingClientRect().toJSON();photoRow.querySelector('.trellis-project-image-full .trellis-avatar-edit').click();void 0;`); // CHANGE: edit the existing library cover without entering Manage.
 // NEW
    await wait(`!!photoRow.querySelector('.trellis-avatar-control').trellisAvatarEdit?.image`, 'full image crop source loaded through IPC'); // NEW
    const fullCrop = await run(`(()=>{const control=photoRow.querySelector('.trellis-avatar-control'),r=control.getBoundingClientRect();control.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));return {ratio:r.width/r.height,shapes:photoRow.querySelectorAll('[data-avatar-shape]').length,anchored:r.x===coverBefore.x&&r.y===coverBefore.y&&r.width===coverBefore.width,slider:!!photoRow.querySelector('input[type=range]')};})()`); // CHANGE
    assert.equal(fullCrop.anchored, true); assert.equal(fullCrop.slider, false); // CHANGE
    const corner = await run(`(()=>{const r=photoRow.querySelector('.trellis-project-image-full [data-avatar-corner=nw]').getBoundingClientRect(),frame=photoRow.querySelector('.trellis-avatar-control').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),dx:Math.round(frame.width/4),dy:Math.round(frame.height/4)};})()`); // CHANGE
    window.webContents.sendInputEvent({ type: 'mouseMove', x: corner.x, y: corner.y }); // CHANGE
    await run(`window.libraryPointer=new Promise(resolve=>document.addEventListener('pointerdown',()=>resolve(true),{once:true,capture:true}));void 0;`); // CHANGE
    window.webContents.sendInputEvent({ type: 'mouseDown', x: corner.x, y: corner.y, button: 'left', clickCount: 1 }); await run('window.libraryPointer'); // CHANGE
    await run(`window.libraryPointer=new Promise(resolve=>document.addEventListener('pointermove',()=>resolve(true),{once:true,capture:true}));void 0;`); // CHANGE
    window.webContents.sendInputEvent({ type: 'mouseMove', x: corner.x-corner.dx, y: corner.y-corner.dy }); await run('window.libraryPointer'); // CHANGE
    window.webContents.sendInputEvent({ type: 'mouseUp', x: corner.x-corner.dx, y: corner.y-corner.dy, button: 'left', clickCount: 1 }); // CHANGE
    const coverZoom = await run(`photoRow.querySelector('.trellis-avatar-control').trellisAvatarEdit.zoom`); assert.ok(coverZoom > 1.4 && coverZoom < 1.6); // CHANGE: real corner input replaces the removed slider.
    assert.ok(Math.abs(fullCrop.ratio-16/9)<0.06); assert.equal(fullCrop.shapes,0); await capture('library-cover-editor.png'); // CHANGE // NEW
    await run(`photoRow.querySelector('[data-avatar-action=save]').click();void 0;`); // NEW
    await wait(`!document.querySelector('.trellis-avatar-editor')`, 'accepted full crop save'); // NEW
    assert.equal(await run(`smokeUi.__trellisGardenHome.activeLibraryDetail`), null); // CHANGE
    const cards = await run(`(()=>{const state=smokeUi.__trellisGardenHome;state.projectsBody.scrollTop=0;window.layoutRow=state.privateRows.querySelector('.trellis-library-project');window.layoutOpen=layoutRow.querySelector('button');return {layout:state.projectsRoot.dataset.projectLayout,columns:getComputedStyle(layoutRow.parentElement).gridTemplateColumns.split(' ').length,previewRatio:(()=>{const r=layoutRow.querySelector('.trellis-project-image-full .trellis-project-image-frame')?.getBoundingClientRect()||layoutRow.querySelector('.trellis-project-image-full .trellis-avatar-wrap').getBoundingClientRect();return r.width/r.height;})(),overflow:state.projectsRoot.scrollWidth>state.projectsRoot.clientWidth+1};})()`); // NEW
    assert.equal(cards.layout, 'cards'); assert.ok(cards.columns >= 2); assert.ok(Math.abs(cards.previewRatio - 16/9) < 0.06); assert.equal(cards.overflow, false); await capture('library-private-cards.png'); // NEW
    const list = await run(`(()=>{const state=smokeUi.__trellisGardenHome;state.layoutControls[1].click();return {layout:state.projectsRoot.dataset.projectLayout,sameRow:state.privateRows.querySelector('.trellis-library-project')===layoutRow,sameControl:layoutRow.querySelector('button')===layoutOpen,previewWidth:layoutRow.querySelector('.trellis-project-preview').getBoundingClientRect().width,stored:localStorage.getItem('trellis.gardenProjects.layout.v1.'+state.session.identityId)};})()`); // NEW
    assert.deepEqual(list, { layout: 'list', sameRow: true, sameControl: true, previewWidth: 96, stored: 'list' }); await capture('library-compact-list.png'); // CHANGE
    await run(`selectPhotoRow();photoRow.scrollIntoView({block:'nearest'});window.thumbnailBefore=photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-control').getBoundingClientRect().toJSON();photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-edit').click();void 0;`); // CHANGE
    await wait(`!!photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-control').trellisAvatarEdit?.image`, 'thumbnail editor inherits original source'); // NEW
    const landscapeFrame = await run(`(()=>{const r=photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-control').getBoundingClientRect();return {ratio:r.width/r.height,anchored:r.x===thumbnailBefore.x&&r.y===thumbnailBefore.y&&r.width===thumbnailBefore.width};})()`); // CHANGE
    assert.ok(Math.abs(landscapeFrame.ratio-16/9)<0.02); assert.equal(landscapeFrame.anchored,true); // CHANGE
    await run(`photoRow.querySelector('[data-avatar-action=save]').click();void 0;`); await wait(`!document.querySelector('.trellis-avatar-editor')`, 'accepted landscape thumbnail'); // CHANGE
    const landscape = await run(`trellisGardenLibrary.projectImages({diagramId:photoGarden.entry.diagramId})`); assert.equal(landscape.images.thumbnail.editing.shape,'landscape'); // CHANGE
    assert.deepEqual(await run(`(async()=>{const record=await trellisGardenLibrary.projectImages({diagramId:photoGarden.entry.diagramId}),image=new Image();image.src=record.images.thumbnail.dataUrl;await image.decode();return [image.naturalWidth,image.naturalHeight];})()`),[96,54]); // CHANGE
    await run(`selectPhotoRow();photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-edit').click();void 0;`); await wait(`!!photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-control').trellisAvatarEdit?.image`, 'reopened landscape crop'); // CHANGE
    await run(`smokeUi.__trellisGardenHome.layoutControls[0].click();void 0;`); await wait(`!!smokeUi.__trellisGardenHome.confirmation`, 'crop navigation prompt'); // CHANGE
    await run(`[...smokeUi.__trellisGardenHome.confirmation.controls.querySelectorAll('button')].find(button=>button.textContent==='Cancel').click();void 0;`); // CHANGE
    assert.equal(await run(`smokeUi.__trellisGardenHome.projectsRoot.dataset.projectLayout`),'list'); // CHANGE
    await capture('library-thumbnail-editor.png'); // NEW
    await run(`photoRow.querySelector('[data-avatar-shape=hexagon]').click();photoRow.querySelector('[data-avatar-action=save]').click();void 0;`); // NEW
    await wait(`!document.querySelector('.trellis-avatar-editor')`, 'accepted custom thumbnail'); // NEW
    const saved=await run(`trellisGardenLibrary.projectImages({diagramId:photoGarden.entry.diagramId})`); assert.equal(saved.images.thumbnail.editing.shape,'hexagon'); assert.equal(saved.images.full.editing.zoom,coverZoom); // CHANGE
    await capture('library-custom-thumbnail.png'); // NEW
    await run(`selectPhotoRow();photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-remove').click();void 0;`); // CHANGE
    await wait(`!photoRow.querySelector('.trellis-project-image-thumbnail').classList.contains('has-custom-thumbnail')`, 'thumbnail reset follows full image'); // NEW // NEW
    await run(`smokeUi.hideDialog();TrellisGardenHome.showProjects(smokeUi);smokeUi.__trellisGardenHome.setProjectView('private');void 0;`); await wait(`smokeUi.__trellisGardenHome.projectsRoot?.dataset.projectLayout==='list'`, 'remembered list layout'); // NEW
    window.setSize(500, 680); await run(`smokeUi.__trellisGardenHome.layoutControls[0].click();void 0;`); await capture('library-cards-narrow.png'); // NEW
    for (const layout of ['cards', 'list']) { // NEW
        await run(`smokeUi.__trellisGardenHome.layoutControls[${layout === 'cards' ? 0 : 1}].click();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`); // NEW
        const narrow = await run(`(()=>{const state=smokeUi.__trellisGardenHome,root=state.projectsRoot;return root.scrollWidth<=root.clientWidth+1&&state.projectsBody.scrollWidth<=state.projectsBody.clientWidth+1;})()`); assert.equal(narrow, true, layout + ' must fit a narrow window'); // NEW
    } // NEW
    await capture('library-list-narrow.png'); // CHANGE
    await run(`selectPhotoRow();photoRow.querySelector('.trellis-project-image-thumbnail .trellis-avatar-edit').click();void 0;`); // CHANGE
    await wait(`!!photoRow.querySelector('.trellis-avatar-editor')`, 'narrow thumbnail editor'); await capture('library-thumbnail-editor-narrow.png'); // NEW
    assert.equal(await run(`smokeUi.__trellisGardenHome.projectsBody.scrollWidth<=smokeUi.__trellisGardenHome.projectsBody.clientWidth+1`),true); // CHANGE
    assert.ok(await run(`photoRow.querySelector('.trellis-project-info').getBoundingClientRect().width>150`)); // NEW: details cannot collapse into the thumbnail column. // NEW
    await run(`photoRow.querySelector('[data-avatar-action=cancel]').click();void 0;`); // NEW
    console.log('LIBRARY_LAYOUT_PRODUCTION_OK', output); // NEW
}; // NEW
