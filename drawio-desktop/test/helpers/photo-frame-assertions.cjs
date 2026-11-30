/** Chromium acceptance checks reused by the creation-image fixture; all photos and renderer profiles are synthetic. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
module.exports = async function verifyPhotoFrames(window, output) { // NEW
    const project = path.resolve(__dirname, '../..'), run = code => window.webContents.executeJavaScript(code); // NEW
    const source = name => fs.readFileSync(path.join(project, 'drawio/src/main/webapp', name), 'utf8'); // NEW
    const settle = () => run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
    const capture = async name => { await settle(); const image = await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); fs.writeFileSync(path.join(output, name + '.png'), image.toPNG()); return image; }; // NEW
    await run('creationUi.hideDialog();void 0;'); // NEW
    for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js', 'trellis-content-policy.js', 'trellis-project-images.js']) await run(source('js/' + name) + ';void 0;'); // NEW
    // Use the actual task-avatar builder without installing the unrelated task/graph runtime. // NEW
    const tasks = source('plugins/garden_planner_plugins/Garden_Task_Manager.js'); // NEW
    const taskStart = tasks.indexOf('    function roleInitials('), taskEnd = tasks.indexOf('    function makeRoleAssigneePillNode('); // NEW
    assert.ok(taskStart > 0 && taskEnd > taskStart); await run(tasks.slice(taskStart, taskEnd) + ';void 0;'); // NEW
    await run(` // NEW
        const style=document.createElement('style');style.textContent='.photo-test-gallery{position:absolute;inset:0;overflow:auto;box-sizing:border-box;padding:24px;background:var(--trellis-surface-canvas);color:var(--trellis-surface-ink)}.photo-test-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.photo-test-gallery [hidden]{display:none!important}.photo-test-grid figure{margin:0;min-width:0}.photo-test-grid figcaption{font-size:12px;margin-bottom:8px}.photo-test-grid .trellis-avatar-wrap{margin:0 0 12px}.photo-test-large{width:320px;max-width:90%;margin:16px 0}.photo-test-hide .trellis-photo-frame::after,.photo-test-hide .trellis-photo-contour{visibility:hidden!important}';document.head.append(style); // NEW
        const gallery=document.createElement('section');gallery.className='photo-test-gallery trellis-surfaces';document.body.append(gallery); // NEW
        const grid=document.createElement('div');grid.className='photo-test-grid trellis-profile-form';gallery.append(grid); // NEW
        function testPhoto(shape,color,width=96,height=96){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,width,height);return {version:'1',dataUrl:canvas.toDataURL(),shape,mimeType:'image/png'};} // NEW
        for(const color of ['white','#111','rgba(100,160,80,.3)'])for(const shape of ['circle','rounded','square','hexagon']){ // NEW
            const figure=document.createElement('figure'),caption=document.createElement('figcaption');caption.textContent=shape+' / '+color;figure.append(caption); // NEW
            const record=testPhoto(shape,color),photo=TrellisSplashEnhancements.createAvatarControl(document,{read:()=>record,write:()=>true,clear:()=>false});figure.append(photo);grid.append(figure); // NEW
            photo.dataset.testShape=shape;photo.dataset.testColor=color; // NEW
        } // NEW
        const largeHost=document.createElement('div');largeHost.className='photo-test-large trellis-project-image-host trellis-project-image-full';gallery.append(largeHost); // NEW
        const full=testPhoto('square','white',640,360),large=TrellisSplashEnhancements.createAvatarControl(document,{read:()=>full,write:()=>true,clear:()=>false},{aspectRatio:16/9,exportWidth:640,exportHeight:360,shapes:[],defaultShape:'square'});largeHost.append(large); // NEW
        const linkedHost=document.createElement('div');gallery.append(linkedHost);const linkedRecord=testPhoto('hexagon','white'); // NEW
        const originalSource=TrellisPersonalProfile.avatarImageSource(linkedRecord);TrellisProfileUI.editor(linkedHost,{avatar:linkedRecord},{photoMode:'linked',readOnly:true}); // NEW
        linkedHost.querySelectorAll('.trellis-home-field').forEach(node=>node.hidden=true); // NEW
        const eligible={id:'test',name:'Test Person',roleTitle:'Gardener',cell:{},eligible:true,imageSource:originalSource}; // NEW
        const task=makeRoleAvatarNode(eligible,16),warning=makeRoleAvatarNode({...eligible,eligible:false},24),initials=makeRoleAvatarNode({...eligible,imageSource:''},24);gallery.append(task,warning,initials); // NEW
        window.photoTest={gallery,grid,largeHost,large,full,linkedHost,linkedRecord,originalSource,task,warning,initials}; // NEW
        Promise.all([...gallery.querySelectorAll('img')].map(image=>image.decode())).then(()=>true); // NEW
    `); // NEW
    const geometry = await run(`JSON.stringify([...photoTest.grid.querySelectorAll('.trellis-avatar-control')].map(node=>[node.clientWidth,node.clientHeight]))`); // NEW
    for (const scale of [1, 1.25, 1.5]) { // NEW
        window.webContents.setZoomFactor(scale); window.setSize(1100, 850); // NEW
        for (const theme of ['parchment', 'midnight']) { // NEW
            await run(`document.documentElement.setAttribute('data-trellis-dialog-theme',${JSON.stringify(theme)});void 0;`); await settle(); // NEW
            const state = await run(`(()=>{const {gallery,grid,large,task,warning,initials,linkedHost,originalSource}=photoTest;return {outline:getComputedStyle(gallery).getPropertyValue('--trellis-photo-outline').trim(),photos:grid.querySelectorAll('.trellis-photo-visible').length,geometry:JSON.stringify([...grid.querySelectorAll('.trellis-avatar-control')].map(node=>[node.clientWidth,node.clientHeight])),pointers:[...gallery.querySelectorAll('.trellis-photo-contour')].every(node=>getComputedStyle(node).pointerEvents==='none'),shadow:getComputedStyle(large).boxShadow,thumbsFlat:[...grid.querySelectorAll('.trellis-avatar-wrap')].every(node=>getComputedStyle(node).boxShadow==='none'),taskBorder:getComputedStyle(task).borderColor,warningBorder:warning.style.borderTopWidth+' '+getComputedStyle(warning).borderColor,initials:initials.classList.contains('trellis-photo-visible'),linked:linkedHost.querySelector('img').src===originalSource&&linkedHost.querySelector('.trellis-photo-visible')!==null};})()`); // NEW
            assert.equal(state.outline, theme === 'parchment' ? 'rgba(0,0,0,.30)' : 'rgba(255,255,255,.25)'); // NEW
            assert.equal(state.photos, 12); assert.equal(state.geometry, geometry, 'decoration and zoom preserve crop coordinates'); // NEW
            assert.equal(state.pointers, true); assert.notEqual(state.shadow, 'none'); assert.equal(state.thumbsFlat, true); // NEW
            assert.equal(state.taskBorder, theme === 'parchment' ? 'rgba(0, 0, 0, 0.3)' : 'rgba(255, 255, 255, 0.25)'); // NEW
            assert.equal(state.warningBorder, '2px rgb(217, 119, 6)'); assert.equal(state.initials, false); assert.equal(state.linked, true); // NEW
            await capture('photo-frames-' + theme + '-' + scale); // NEW
        } // NEW
    } // NEW
    // Compare actual composited pixels with decoration hidden, testing all six hexagon edges. // NEW
    window.webContents.setZoomFactor(1); window.setSize(1100, 850); // NEW
    await run(`document.documentElement.setAttribute('data-trellis-dialog-theme','parchment');photoTest.gallery.scrollTop=0;void 0;`); // NEW
    const bounds = await run(`(()=>{const r=photoTest.grid.querySelector('[data-test-shape=hexagon][data-test-color=white] .trellis-avatar-control').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,viewport:innerWidth};})()`); // NEW
    const outlined = await capture('hexagon-outline'); await run(`photoTest.gallery.classList.add('photo-test-hide');void 0;`); // NEW
    const undecorated = await capture('hexagon-no-outline'); await run(`photoTest.gallery.classList.remove('photo-test-hide');void 0;`); // NEW
    const bitmapA = outlined.toBitmap(), bitmapB = undecorated.toBitmap(), size = outlined.getSize(), ratio = size.width / bounds.viewport; // NEW
    for (const [u, v] of [[.5, 0], [.875, .25], [.875, .75], [.5, 1], [.125, .75], [.125, .25]]) { // NEW
        const x = Math.round((bounds.x + bounds.width * u) * ratio), y = Math.round((bounds.y + bounds.height * v) * ratio); let difference = 0; // NEW
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const offset = ((y + dy) * size.width + x + dx) * 4; difference = Math.max(difference, bitmapB[offset] - bitmapA[offset]); } // NEW
        assert.ok(difference > 12, 'visible contour at hexagon edge ' + u + ',' + v + ': ' + difference); // NEW
    } // NEW
    await run(`photoTest.large.querySelector('.trellis-avatar-edit').click();void 0;`); // NEW
    await run(`new Promise((resolve,reject)=>{let n=0;const ready=()=>photoTest.large.querySelector('.trellis-avatar-control').trellisAvatarEdit?.image?resolve():n++>200?reject(Error('Large crop failed to decode')):setTimeout(ready,10);ready();})`); // NEW
    assert.equal(await run(`getComputedStyle(photoTest.large).boxShadow`), 'none', 'cropping suppresses the full-image shadow'); // NEW
    assert.equal(await run(`photoTest.large.querySelector('.trellis-avatar-control').classList.contains('trellis-photo-visible')`), true); // NEW
    await run(`photoTest.largeHost.querySelector('[data-avatar-action=cancel]').click();void 0;`); // NEW
    assert.notEqual(await run(`getComputedStyle(photoTest.large).boxShadow`), 'none'); // NEW
    window.setSize(500, 850); // NEW
    for (const theme of ['parchment', 'midnight']) { await run(`document.documentElement.setAttribute('data-trellis-dialog-theme',${JSON.stringify(theme)});void 0;`); await capture('photo-frames-' + theme + '-narrow'); } // NEW
    assert.equal(await run(`photoTest.gallery.scrollWidth<=photoTest.gallery.clientWidth`), true, 'photo shadows introduce no horizontal scrolling'); // NEW
    await run(`photoTest.task.querySelector('img').src='data:image/png;base64,broken';void 0;`); await settle(); // NEW
    assert.equal(await run(`photoTest.task.classList.contains('trellis-photo-visible')`), false, 'failed photos restore the original initials border'); // NEW
    assert.equal(await run(`TrellisPersonalProfile.avatarImageSource(photoTest.linkedRecord)===photoTest.originalSource`), true, 'the diagram/export representation is unchanged'); // NEW
    await run(`photoTest.gallery.remove();document.documentElement.setAttribute('data-trellis-dialog-theme','midnight'); // NEW
        const images={version:1,full:photoTest.full,thumbnail:testPhoto('hexagon','white')}; // NEW
        shared.projectImages=images;trellisGardenLibrary.list=async()=>({gardens:[{...shared,canRename:true}]}); // NEW
        window.photoUi={...testUi,__trellisGardenHome:undefined};TrellisGardenHome.showProjects(photoUi);void 0;`); // NEW
    window.setSize(1100, 850); // NEW
    await run(`new Promise(resolve=>{const ready=()=>Object.values(photoUi.__trellisGardenHome.sectionLoads).every(load=>!load.loading)?resolve():setTimeout(ready,5);ready();})`); // NEW
    for (const layout of ['list', 'cards']) { // NEW
        await run(`photoUi.__trellisGardenHome.layoutControls[${layout === 'cards' ? 0 : 1}].click();void 0;`); // NEW
        await run(`Promise.all([...photoUi.__trellisGardenHome.projectsRoot.querySelectorAll('img')].map(image=>image.decode()))`); // NEW
        const library = await run(`(()=>{const root=photoUi.__trellisGardenHome.projectsRoot,row=root.querySelector('[data-project-focus="shared:open"]').closest('.trellis-library-project'),thumb=row.querySelector('.trellis-project-image-thumbnail .trellis-photo-frame'),full=row.querySelector('.trellis-project-image-full .trellis-photo-frame');return {outline:getComputedStyle(root).getPropertyValue('--trellis-photo-outline').trim(),thumb:thumb?.classList.contains('trellis-photo-visible'),full:full?.classList.contains('trellis-photo-visible'),thumbShadow:thumb&&getComputedStyle(thumb).boxShadow,fullShadow:full&&getComputedStyle(full).boxShadow};})()`); // NEW
        assert.equal(library.outline, 'rgba(0,0,0,.30)', 'library retains Parchment photo tokens under Night mode'); // NEW
        assert.equal(library.thumb, true); assert.equal(library.full, true); assert.equal(library.thumbShadow, 'none'); assert.notEqual(library.fullShadow, 'none'); // NEW
        await capture('photo-library-' + layout); // NEW
    } // NEW
    await run(`trellisGardenLibrary.projectImages=async()=>({images,versions:{full:'full-v1',thumbnail:'thumb-v1'}});photoUi.__trellisGardenHome.projectsRoot.querySelector('[data-project-focus="shared:menu"]').click();void 0;`); // NEW
    await run(`Promise.all([...photoUi.__trellisGardenHome.allRows.querySelectorAll('img')].map(image=>image.decode()))`); // NEW
    const management = await run(`(()=>{const root=photoUi.__trellisGardenHome.allRows.querySelector('[data-project-focus="shared:open"]').closest('.trellis-library-project'),full=root.querySelector('.trellis-project-image-full .trellis-photo-frame'),thumb=root.querySelector('.trellis-project-image-thumbnail .trellis-photo-frame');return {photos:root.querySelectorAll('.trellis-photo-frame.trellis-photo-visible').length,fullShadow:getComputedStyle(full).boxShadow,thumbShadow:getComputedStyle(thumb).boxShadow};})()`); // CHANGE: direct actions retain the decorated library images without a management screen.
    assert.equal(management.photos, 2); assert.notEqual(management.fullShadow, 'none'); assert.equal(management.thumbShadow, 'none'); // NEW
    assert.equal(await run('photoUi.__trellisGardenHome.activeLibraryDetail===null'), true); await capture('photo-library-actions'); // NEW
    await run(`photoUi.__trellisGardenHome.allRows.querySelector('[data-project-focus="shared:menu"]').parentElement.open=false;joined.projectImages=images;photoUi.__trellisGardenHome.projectLoadHeaders.communities.reload.click();photoUi.__trellisGardenHome.setProjectView('community:community');void 0;`); // NEW
    await run(`new Promise(resolve=>{const ready=()=>photoUi.__trellisGardenHome.sectionLoads.communities.loading?setTimeout(ready,5):resolve();ready();})`); // NEW
    assert.equal(await run(`photoUi.__trellisGardenHome.communitiesRows.querySelectorAll('.trellis-photo-visible').length>=2`), true, 'community garden photos reuse the same frames'); // NEW
    await capture('photo-community'); // NEW
    await run(`photoUi.__trellisGardenHome.setProjectView('shared');shared.projectImages={...images,thumbnail:null};photoUi.__trellisGardenHome.projectLoadHeaders.shared.reload.click();void 0;`); // NEW
    await run(`new Promise(resolve=>{const ready=()=>photoUi.__trellisGardenHome.sectionLoads.shared.loading?setTimeout(ready,5):resolve();ready();})`); // NEW
    const fallback = await run(`(()=>{const row=photoUi.__trellisGardenHome.projectsRoot.querySelector('[data-project-focus="shared:open"]').closest('.trellis-library-project'),frame=row.querySelector('.trellis-project-image-thumbnail .trellis-photo-frame');return {outline:frame.classList.contains('trellis-photo-visible'),shadow:getComputedStyle(frame).boxShadow};})()`); // NEW
    assert.equal(fallback.outline, true); assert.equal(fallback.shadow, 'none', 'full-image fallbacks stay flat in thumbnail slots'); // NEW
    console.log('PHOTO_FRAMES_RENDER_OK', output); // NEW
}; // NEW
