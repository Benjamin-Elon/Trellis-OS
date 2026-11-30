/** Production library journals retain layout state and reuse accepted project crop persistence. */ // NEW
const assert = require('node:assert/strict'); // NEW
module.exports = async function journalLibrary({ window, run, wait, capture }) { // NEW
    const click = label => run('[...document.querySelectorAll(".trellis-journal button")].find(button=>button.textContent===' + JSON.stringify(label) + ').click();void 0'); // NEW
    async function openImages() { // NEW
        await run('window.journalRow=[...smokeUi.__trellisGardenHome.privateRows.querySelectorAll(".trellis-library-project")].find(row=>row.textContent.includes("Managed photo garden"));journalRow.querySelector(".trellis-journal-trigger").click();void 0'); // NEW
        await wait('!!document.querySelector(".trellis-journal-tools")', 'native project journal'); // NEW
        await click('Manage images'); await wait('document.querySelectorAll(".trellis-journal-image-manager .trellis-avatar-control").length===2', 'shared project image manager'); // NEW
    } // NEW
    await run('smokeUi.__trellisGardenHome.layoutControls[0].click();void 0'); await capture('library-private-cards.png'); // NEW
    await openImages(); await run('window.managedImageHost=document.querySelector(".trellis-journal-image-manager");managedImageHost.querySelector(".trellis-project-image-full .trellis-avatar-edit").click();void 0'); // NEW
    await wait('!!managedImageHost.querySelector(".trellis-project-image-full .trellis-avatar-control").trellisAvatarEdit?.image', 'cover source loaded in viewer'); // NEW
    const full = await run('(()=>{const control=managedImageHost.querySelector(".trellis-project-image-full .trellis-avatar-control"),r=control.getBoundingClientRect();control.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));return {ratio:r.width/r.height,shapes:managedImageHost.querySelectorAll("[data-avatar-shape]").length};})()'); // NEW
    assert.ok(Math.abs(full.ratio-16/9)<.06); assert.equal(full.shapes, 0); await capture('library-cover-editor.png'); // NEW
    await run('managedImageHost.querySelector("[data-avatar-action=save]").click();void 0'); await wait('!document.querySelector(".trellis-avatar-editor")', 'accepted journal cover crop'); // NEW
    await click('Done'); await wait('!!document.querySelector(".trellis-journal-tools")', 'journal restored after cover'); await click('Close'); // NEW
    await run('smokeUi.__trellisGardenHome.layoutControls[1].click();void 0'); await capture('library-compact-list.png'); // NEW
    await openImages(); await run('window.managedImageHost=document.querySelector(".trellis-journal-image-manager");managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-edit").click();void 0'); // NEW
    await wait('!!managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-control").trellisAvatarEdit?.image', 'thumbnail crop in list view'); // NEW
    assert.equal(await run('managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-control").trellisAvatarEdit.shape'), 'landscape'); // NEW
    await capture('library-thumbnail-editor.png'); await run('managedImageHost.querySelector("[data-avatar-shape=hexagon]").click();managedImageHost.querySelector("[data-avatar-action=save]").click();void 0'); // NEW
    await wait('!document.querySelector(".trellis-avatar-editor")', 'accepted custom thumbnail'); // NEW
    const saved = await run('trellisGardenLibrary.projectImages({diagramId:photoGarden.entry.diagramId})'); assert.equal(saved.images.thumbnail.editing.shape, 'hexagon'); // NEW
    await run('managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-remove").click();void 0'); // NEW
    await wait('!managedImageHost.querySelector(".trellis-project-image-thumbnail").classList.contains("has-custom-thumbnail")', 'thumbnail override removed'); // NEW
    await click('Done'); await wait('!!document.querySelector(".trellis-journal-tools")', 'journal restored after thumbnail'); await click('Close'); // NEW
    for (const layout of ['cards', 'list']) { // NEW
        await run('smokeUi.__trellisGardenHome.layoutControls[' + (layout === 'cards' ? 0 : 1) + '].click();void 0'); window.setSize(500, 680); // NEW
        assert.equal(await run('(()=>{const s=smokeUi.__trellisGardenHome;return s.projectsRoot.scrollWidth<=s.projectsRoot.clientWidth+1&&s.projectsBody.scrollWidth<=s.projectsBody.clientWidth+1;})()'), true); // NEW
        await capture('library-' + layout + '-narrow.png'); // NEW
    } // NEW
    await openImages(); await run('window.managedImageHost=document.querySelector(".trellis-journal-image-manager");managedImageHost.querySelector(".trellis-project-image-thumbnail .trellis-avatar-edit").click();void 0'); // NEW
    await wait('!!document.querySelector(".trellis-avatar-editor")', 'narrow viewer crop'); await capture('library-thumbnail-editor-narrow.png'); // NEW
    assert.equal(await run('(()=>{const b=document.querySelector(".trellis-journal-body");return b.scrollWidth<=b.clientWidth+1;})()'), true); // NEW
    await run('managedImageHost.querySelector("[data-avatar-action=cancel]").click();void 0'); await click('Done'); await wait('!!document.querySelector(".trellis-journal-tools")', 'narrow journal restored'); await click('Close'); // NEW
    console.log('LIBRARY_LAYOUT_PRODUCTION_OK'); // NEW
}; // NEW

