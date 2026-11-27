/** Exercise production library crop controls and CSS independently of full-app renderer startup. */ // CHANGE
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // CHANGE
module.exports = async function inPlaceImages(window, output) { // CHANGE
    const project = path.resolve(__dirname, '../..'), run = code => window.webContents.executeJavaScript(code); // CHANGE
    for (const file of ['trellis-content-policy.js', 'trellis-project-images.js']) await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js', file), 'utf8') + ';void 0;'); // CHANGE
    await run(` // CHANGE
        creationUi.hideDialog();window.originalImageLibrary={...trellisGardenLibrary}; // CHANGE
        const source=document.createElement('canvas');source.width=1024;source.height=640;const paint=source.getContext('2d');paint.fillStyle='#e86d48';paint.fillRect(0,0,512,640);paint.fillStyle='#508040';paint.fillRect(512,0,512,640); // CHANGE
        const cover=document.createElement('canvas');cover.width=640;cover.height=360;cover.getContext('2d').drawImage(source,0,32,1024,576,0,0,640,360); // CHANGE
        window.inlineImages={version:1,full:{version:'1',dataUrl:cover.toDataURL(),editing:{sourceDataUrl:source.toDataURL(),centerX:.5,centerY:.5,zoom:1,shape:'square'}},thumbnail:null}; // CHANGE
        trellisGardenLibrary.list=async()=>({gardens:['photo','neighbor'].map(diagramId=>({diagramId,name:diagramId+' garden',source:'library',available:true,canRename:true,projectImages:TrellisProjectImages.display(inlineImages)}))}); // CHANGE
        trellisGardenLibrary.projectImages=async()=>({images:inlineImages,versions:{full:'full-v1',thumbnail:'thumbnail-v1'}}); // CHANGE
        trellisGardenLibrary.setProjectImage=async input=>{inlineImages=TrellisProjectImages.normalize({...inlineImages,[input.target]:input.image});return {images:inlineImages,versions:{full:'full-v2',thumbnail:'thumbnail-v2'}};}; // CHANGE
        window.inlineUi={...testUi,__trellisGardenHome:undefined,dialogs:[],showDialog(panel,width,height,_modal,closable,onClose){const container=document.createElement('div');container.className='geDialog';container.style.width=width+'px';container.style.height=height+'px';container.append(panel);document.body.append(container);this.dialog={container,onClose};this.dialogs.push(this.dialog);},hideDialog(cancel,_escape,match){const dialog=this.dialog;if(!dialog||match&&dialog.container.firstChild!==match||dialog.onClose?.(cancel)===false)return;dialog.container.remove();this.dialogs.pop();this.dialog=this.dialogs.at(-1)||null;}}; // CHANGE
        TrellisGardenHome.showProjects(inlineUi);inlineUi.__trellisGardenHome.setProjectView('private');void 0; // CHANGE
    `); // CHANGE
    async function wait(expression, label) { // CHANGE
        for (let attempt = 0; attempt < 100; attempt++) { if (await run(expression)) return; await new Promise(resolve => setTimeout(resolve, 30)); } // CHANGE
        fs.writeFileSync(path.join(output, 'in-place-failure.html'), await run('document.documentElement.outerHTML')); // CHANGE
        throw new Error('In-place rendering wait failed: ' + label + ': ' + await run('inlineUi.__trellisGardenHome.projectsRoot.innerText.slice(0,3000)')); // CHANGE
    } // CHANGE
    await wait(`!!inlineUi.__trellisGardenHome.privateRows.querySelector('[data-project-focus="photo:manage"]')`, 'library rows'); // CHANGE
    for (const width of [1100, 760, 500, 380]) for (const layout of ['cards', 'list']) { // CHANGE
        window.setSize(width, 850); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE: observe the renderer resize before measuring its saved frame.
        await run(`(()=>{const state=inlineUi.__trellisGardenHome;state.setProjectView('private');state.layoutControls[${layout === 'cards' ? 0 : 1}].click();window.inlineRow=state.privateRows.querySelector('[data-project-focus="photo:manage"]').closest('.trellis-library-project');window.inlineControl=inlineRow.querySelector('.trellis-project-image-${layout === 'cards' ? 'full' : 'thumbnail'} .trellis-avatar-control');inlineControl.scrollIntoView({block:'nearest'});const r=inlineControl.getBoundingClientRect(),row=inlineRow.getBoundingClientRect();window.inlineBefore={x:r.x-row.x,y:r.y-row.y,width:r.width};inlineControl.parentNode.querySelector('.trellis-avatar-edit').click();})()`); // CHANGE
        await wait(`!!inlineControl.trellisAvatarEdit?.image`, layout + ' crop at ' + width); // CHANGE
        const state = await run(`(()=>{const r=inlineControl.getBoundingClientRect(),row=inlineRow.getBoundingClientRect(),root=inlineUi.__trellisGardenHome.projectsRoot,panel=inlineControl.trellisAvatarEdit.panel,p=panel.getBoundingClientRect();return {anchored:Math.abs(r.x-row.x-inlineBefore.x)<1&&Math.abs(r.y-row.y-inlineBefore.y)<1&&Math.abs(r.width-inlineBefore.width)<1,ratio:r.width/r.height,inline:panel.parentNode===inlineRow,manage:inlineUi.__trellisGardenHome.activeLibraryDetail===null,extras:!!panel.querySelector('input[type=range],.trellis-project-image-utilities'),fits:root.scrollWidth<=root.clientWidth+1&&p.width<=row.width+1};})()`); // CHANGE
        assert.equal(state.anchored, true, layout + ' frame stays anchored at ' + width); assert.ok(Math.abs(state.ratio-16/9)<.03); // CHANGE
        assert.equal(state.inline, true); assert.equal(state.manage, true); assert.equal(state.extras, false); assert.equal(state.fits, true, layout + ' controls fit at ' + width); // CHANGE
        if (width === 1100 && layout === 'list') { // CHANGE
            for (const shape of ['circle', 'rounded', 'square', 'hexagon', 'landscape']) { // CHANGE
                const geometry = await run(`(()=>{inlineRow.querySelector('[data-avatar-shape=${shape}]').click();const r=inlineControl.getBoundingClientRect(),row=inlineRow.getBoundingClientRect();return {ratio:r.width/r.height,width:r.width,x:r.x-row.x,y:r.y-row.y};})()`); // CHANGE
                assert.ok(Math.abs(geometry.ratio-(shape === 'landscape' ? 16/9 : 1))<.03); assert.equal(geometry.width, await run('inlineBefore.width')); // CHANGE
                assert.ok(Math.abs(geometry.x-await run('inlineBefore.x'))<1); // CHANGE
                assert.ok(Math.abs(geometry.y-await run('inlineBefore.y'))<1, 'shape changes retain the top anchor'); // CHANGE
            } // CHANGE
            await run(`inlineUi.__trellisGardenHome.layoutControls[0].click();void 0;`); // CHANGE
            assert.equal(await run(`!!inlineUi.__trellisGardenHome.confirmation&&inlineUi.__trellisGardenHome.projectsRoot.inert`), true); // CHANGE
            await run(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));void 0;`); // CHANGE
            assert.equal(await run(`!inlineUi.__trellisGardenHome.confirmation&&!!inlineControl.trellisAvatarEdit`), true); // CHANGE
            const expected = await run(`(()=>{const d=inlineControl.trellisAvatarEdit,canvas=document.createElement('canvas');canvas.width=96;canvas.height=54;const width=Math.min(d.width,d.height*16/9)/d.zoom,height=width*9/16;canvas.getContext('2d').drawImage(d.image,d.centerX*d.width-width/2,d.centerY*d.height-height/2,width,height,0,0,96,54);return canvas.toDataURL();})()`); // CHANGE
            await run(`inlineRow.querySelector('[data-avatar-action=save]').click();void 0;`); await wait(`!document.querySelector('.trellis-avatar-editor')`, 'landscape save'); // CHANGE
            assert.equal(await run(`inlineImages.thumbnail.dataUrl`), expected, 'landscape export matches the composed crop'); // CHANGE
            assert.equal(await run(`inlineImages.thumbnail.editing.shape`), 'landscape'); // CHANGE
        } else { // CHANGE
            if (width === 380) fs.writeFileSync(path.join(output, 'in-place-' + layout + '-380.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // CHANGE
            await run(`inlineRow.querySelector('[data-avatar-action=cancel]').click();void 0;`); // CHANGE
        } // CHANGE
    } // CHANGE
    await run(`inlineUi.hideDialog();Object.assign(trellisGardenLibrary,originalImageLibrary);delete trellisGardenLibrary.projectImages;delete trellisGardenLibrary.setProjectImage;void 0;`); window.setSize(1100, 850); // CHANGE
    console.log('IN_PLACE_IMAGES_RENDER_OK'); // CHANGE
}; // CHANGE
