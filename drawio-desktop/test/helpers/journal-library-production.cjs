/** Production library journals retain layout state and reuse accepted project crop persistence. */ // NEW
const assert = require('node:assert/strict'); // NEW
module.exports = async function journalLibrary({ window, run, wait, capture }) { // NEW
    async function click(label) {
        // Journal tools appear before the asynchronous entries read mounts the footer.
        const target = '[...document.querySelectorAll(".trellis-journal button")].find(button=>button.textContent===' + JSON.stringify(label) + '&&!button.disabled)';
        await wait('!!' + target, 'journal button ' + label);
        await run(target + '.click();void 0');
    }
    async function openImages() {
        const layout = await run(`(()=>{
            const state=smokeUi.__trellisGardenHome;
            const row=[...state.privateRows.querySelectorAll('.trellis-library-project')].find(row=>row.textContent.includes('Managed photo garden'));
            const action=[...row.querySelectorAll('.trellis-journal-trigger')].find(button=>button.getClientRects().length);
            const host=action.parentElement, frame=host.querySelector('.trellis-avatar-control'), pencil=host.querySelector('.trellis-avatar-edit');
            frame.focus();
            const editable=document.activeElement===frame && getComputedStyle(pencil).visibility==='visible';
            action.focus();
            const photo=frame.getBoundingClientRect(), label=action.getBoundingClientRect();
            return { editable, focused:document.activeElement===action, text:action.textContent, below:label.top>photo.bottom,
                aligned:label.x===photo.x&&label.width===photo.width, width:photo.width,
                fits:action.scrollWidth<=action.clientWidth&&action.scrollHeight<=action.clientHeight&&label.height<=28,
                list:state.projectsRoot.dataset.projectLayout==='list', narrow:matchMedia('(max-width:480px)').matches };
        })()`);
        assert.deepEqual(layout, { editable:true, focused:true, text:'View journal →', below:true, aligned:true,
            width:layout.list ? (layout.narrow ? 88 : 96) : layout.width, fits:true, list:layout.list, narrow:layout.narrow });
        const keyCode = layout.narrow ? 'Space' : 'Enter';
        window.webContents.focus();
        window.webContents.sendInputEvent({ type:'keyDown', keyCode });
        window.webContents.sendInputEvent({ type:'char', keyCode:keyCode === 'Enter' ? '\r' : ' ' });
        window.webContents.sendInputEvent({ type:'keyUp', keyCode });
        await wait('!!document.querySelector(".trellis-journal-tools")', 'native project journal'); // NEW
        await click('Manage images'); await wait('document.querySelectorAll(".trellis-journal-image-manager .trellis-avatar-control").length===2', 'shared project image manager'); // NEW
    } // NEW
    // The row paints saved pixels before the directory finishes reconciling the photo change.
    async function waitForLibrary() {
        await wait('!smokeUi.__trellisGardenHome.sectionLoads.private.loading', 'library refresh after editing a photo');
    }
    await run('smokeUi.__trellisGardenHome.layoutControls[0].click();void 0'); await capture('library-private-cards.png'); // NEW
    const cover = 'smokeUi.__trellisGardenHome.privateRows.querySelector(".trellis-project-image-full")';
    const point = await run(`(()=>{const frame=${cover}.querySelector('.trellis-avatar-control');
        document.activeElement.blur();frame.scrollIntoView({block:'center'});
        const box=frame.getBoundingClientRect();return {x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)};})()`);
    window.webContents.sendInputEvent({ type:'mouseMove', x:2, y:2 });
    window.webContents.sendInputEvent({ type:'mouseMove', ...point });
    await wait(`getComputedStyle(${cover}.querySelector('.trellis-avatar-edit')).visibility==='visible'`, 'hover reveals cover pencil');
    await capture('library-cover-hover.png');
    await run(cover + '.querySelector(".trellis-avatar-edit").click()');
    await wait(cover + '.querySelector(".trellis-avatar-control").trellisAvatarEdit?.image != null', 'inline cover crop');
    assert.equal(await run('!!document.querySelector(".trellis-journal")'), false);
    await capture('library-inline-cover-editor.png');
    await run('smokeUi.__trellisGardenHome.privateRows.querySelector("[data-avatar-action=cancel]").click()');
    await openImages(); await run('window.managedImageHost=document.querySelector(".trellis-journal-image-manager");managedImageHost.querySelector(".trellis-project-image-full .trellis-avatar-edit").click();void 0'); // NEW
    await wait('!!managedImageHost.querySelector(".trellis-project-image-full .trellis-avatar-control").trellisAvatarEdit?.image', 'cover source loaded in viewer'); // NEW
    const full = await run('(()=>{const control=managedImageHost.querySelector(".trellis-project-image-full .trellis-avatar-control"),r=control.getBoundingClientRect();control.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));return {ratio:r.width/r.height,shapes:managedImageHost.querySelectorAll("[data-avatar-shape]").length};})()'); // NEW
    assert.ok(Math.abs(full.ratio-16/9)<.06); assert.equal(full.shapes, 0); await capture('library-cover-editor.png'); // NEW
    await run('managedImageHost.querySelector("[data-avatar-action=save]").click();void 0'); await wait('!document.querySelector(".trellis-avatar-editor")', 'accepted journal cover crop'); // NEW
    await run('trellisGardenLibrary.projectImages({diagramId:photoGarden.entry.diagramId}).then(r=>{window.savedCoverUrl=r.images.full.dataUrl;})');
    await wait('smokeUi.__trellisGardenHome.privateRows.querySelector(".trellis-project-image-full img")?.src===window.savedCoverUrl', 'updated project cover without Reload');
    await waitForLibrary();
    await click('Done'); await wait('!!document.querySelector(".trellis-journal-tools")', 'journal restored after cover'); await click('Close'); // NEW
    await run('smokeUi.__trellisGardenHome.layoutControls[1].click();void 0'); await capture('library-compact-list.png'); // NEW
    await openImages(); await run('window.managedImageHost=document.querySelector(".trellis-journal-image-manager");managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-edit").click();void 0'); // NEW
    await wait('!!managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-control").trellisAvatarEdit?.image', 'thumbnail crop in list view'); // NEW
    assert.equal(await run('managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-control").trellisAvatarEdit.shape'), 'landscape'); // NEW
    await capture('library-thumbnail-editor.png'); await run('managedImageHost.querySelector("[data-avatar-shape=hexagon]").click();managedImageHost.querySelector("[data-avatar-action=save]").click();void 0'); // NEW
    await wait('!document.querySelector(".trellis-avatar-editor")', 'accepted custom thumbnail'); // NEW
    const saved = await run('trellisGardenLibrary.projectImages({diagramId:photoGarden.entry.diagramId})'); assert.equal(saved.images.thumbnail.editing.shape, 'hexagon'); // NEW
    await wait('smokeUi.__trellisGardenHome.privateRows.querySelector(".trellis-project-image-thumbnail .trellis-avatar-control")?.dataset.shape==="hexagon"', 'updated list thumbnail without Reload');
    await waitForLibrary();
    assert.equal(await run(`(()=>{
        const frame=smokeUi.__trellisGardenHome.privateRows.querySelector('.trellis-project-image-thumbnail .trellis-avatar-wrap');
        const crop=frame.getBoundingClientRect(), action=frame.nextElementSibling.getBoundingClientRect();
        return crop.width===96&&crop.height===96&&action.top>crop.bottom&&action.width===crop.width;
    })()`), true, 'the hexagon keeps its square bounds and does not clip the journal button');
    await run('managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-remove").click();void 0'); // NEW
    await wait('!managedImageHost.querySelector(".trellis-project-image-thumbnail").classList.contains("has-custom-thumbnail")', 'thumbnail override removed'); // NEW
    await wait('smokeUi.__trellisGardenHome.privateRows.querySelector(".trellis-project-image-thumbnail img")?.src===window.savedCoverUrl', 'inherited thumbnail without Reload');
    await waitForLibrary();
    await click('Done'); await wait('!!document.querySelector(".trellis-journal-tools")', 'journal restored after thumbnail'); await click('Close'); // NEW
    assert.equal(await run('document.activeElement.matches(".trellis-project-image-thumbnail .trellis-journal-trigger")'), true, 'return focus to the list journal button after editing');
    for (const layout of ['cards', 'list']) { // NEW
        await run('smokeUi.__trellisGardenHome.layoutControls[' + (layout === 'cards' ? 0 : 1) + '].click();void 0'); window.setSize(layout === 'cards' ? 500 : 480, 680);
        assert.equal(await run('(()=>{const s=smokeUi.__trellisGardenHome;return s.projectsRoot.scrollWidth<=s.projectsRoot.clientWidth+1&&s.projectsBody.scrollWidth<=s.projectsBody.clientWidth+1;})()'), true); // NEW
        await capture('library-' + layout + '-narrow.png'); // NEW
    } // NEW
    await openImages(); await run('window.managedImageHost=document.querySelector(".trellis-journal-image-manager");managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-edit").click();void 0'); // NEW
    await wait('!!document.querySelector(".trellis-avatar-editor")', 'narrow viewer crop'); await capture('library-thumbnail-editor-narrow.png'); // NEW
    assert.equal(await run('(()=>{const b=document.querySelector(".trellis-journal-body");return b.scrollWidth<=b.clientWidth+1;})()'), true); // NEW
    await run('managedImageHost.querySelector("[data-avatar-action=cancel]").click();void 0'); await click('Done'); await wait('!!document.querySelector(".trellis-journal-tools")', 'narrow journal restored'); await click('Close'); // NEW
    if (await run('TrellisSyncContract.community>=3&&!!trellisGardenCommunities.browse')) {
        const staleCursor = await run('trellisGardenCommunities.browse({view:"private",cursor:{root:"previous"}}).then(()=>null,error=>error.code)');
        assert.equal(staleCursor, 'PROOF_ROOT_CHANGED', 'the renderer can recognize an obsolete page cursor');
        await run(`(()=>{const state=smokeUi.__trellisGardenHome,id=photoGarden.entry.diagramId;
            state.privateRows.querySelector('[data-project-focus="'+id+':menu"]').click();
            state.privateRows.querySelector('[data-project-focus="'+id+':remove"]').click();})()`);
        await wait('!![...document.querySelectorAll(".trellis-project-confirmation button")].find(b=>b.textContent==="Move to Trash")', 'project removal available');
        await run('[...document.querySelectorAll(".trellis-project-confirmation button")].find(b=>b.textContent==="Move to Trash").click()');
        await wait('!!smokeUi.__trellisGardenHome.privateRows.querySelector(".trellis-library-empty-action")&&!smokeUi.__trellisGardenHome.privateRows.textContent.includes("Managed photo garden")', 'removed project disappears without Reload');
        await run('smokeUi.__trellisGardenHome.setProjectView("trash");void 0');
        const restore = `smokeUi.__trellisGardenHome.trashRows.querySelector('[data-project-focus$=":restore"]')`;
        await wait('!!' + restore, 'project moved to Trash');
        await run(restore + '.click()');
        await wait('!smokeUi.__trellisGardenHome.trashRows.textContent.includes("Managed photo garden")', 'restored project leaves Trash');
        await run('smokeUi.__trellisGardenHome.setProjectView("private");void 0');
        await wait('smokeUi.__trellisGardenHome.privateRows.textContent.includes("Managed photo garden")', 'restored project reappears without Reload');
    }
    console.log('LIBRARY_LAYOUT_PRODUCTION_OK'); // NEW
}; // NEW

