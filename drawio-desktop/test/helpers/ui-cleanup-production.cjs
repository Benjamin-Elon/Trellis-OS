/** Exercise the real toolbar, menu gestures, shortcuts, and desktop commands without editing the diagram. */ // NEW
const assert = require('node:assert/strict'); // NEW
module.exports = async function verifyUiCleanup({ run, until, win }) { // NEW
    await until('!!liveTestUi.toolbar.container.querySelector("[data-trellis-shapes-toggle]")', 'direct Shapes toolbar button'); // NEW
    await until('!liveTestUi.isShapesPanelVisible()&&!liveTestUi.sidebarContainer.style.transition', 'native startup Shapes collapse'); // NEW: do not click while the existing startup animation is still closing the panel.
    await run(`(()=>{ // NEW
        const ui=liveTestUi; ui.hideCurrentMenu(); // NEW
        window.cleanupSmoke={xml:null,modified:ui.getCurrentFile().isModified(),undo:ui.editor.undoManager.history.length,shapes:ui.isShapesPanelVisible(),button:ui.toolbar.container.firstElementChild,width:innerWidth,height:innerHeight, // NEW
            authoredXml(){const document=mxUtils.parseXml(ui.getFileData());for(const page of [...document.getElementsByTagName('diagram')]){const model=Editor.parseDiagramNode(page);model.removeAttribute('dx');model.removeAttribute('dy');while(page.firstChild)page.removeChild(page.firstChild);page.appendChild(document.importNode(model,true));}return mxUtils.getXml(document);}, // CHANGE: dx/dy describe the viewport rather than authored cells or paper settings.
            menu(name){const menu=new mxPopupMenu(()=>{});menu.smartSeparators=true;menu.showDisabled=true;ui.menus.get(name).funct(menu);return menu;}, // NEW
            rows(owner){return [...owner.tbody.children].filter(row=>row.style.display!=='none');}, // NEW
            label(row){return row.querySelector('hr')?'-':row.cells[1].textContent.trim();}, // NEW
            activate(name,label,group){const menu=this.menu(name),owner=group?this.rows(menu).find(row=>this.label(row)===group):menu,row=this.rows(owner).find(row=>this.label(row)===label);if(!row)throw Error('Missing '+label);for(const type of [mxClient.IS_POINTER?'pointerdown':'mousedown',mxClient.IS_POINTER?'pointerup':'mouseup'])row.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true}));menu.destroy();} // NEW
        }; cleanupSmoke.xml=cleanupSmoke.authoredXml(); // CHANGE
    })()`); // NEW
    const menus = await run(`(()=>{const s=cleanupSmoke,edit=s.menu('edit'),view=s.menu('view'),overflow=s.rows(view).find(row=>s.label(row)==='Page Display');try{return {edit:s.rows(edit).map(row=>s.label(row)),view:s.rows(view).map(row=>s.label(row)),overflow:s.rows(overflow).map(row=>s.label(row)),tooltip:s.button.title,label:s.button.getAttribute('aria-label'),icon:s.button.style.backgroundImage.includes(Editor.dockRightImage),breakpoint:s.button.getAttribute('data-min-width')};}finally{edit.destroy();view.destroy();}})()`); // NEW
    assert.deepEqual(menus.edit, ['Undo','Redo','-','Cut','Copy','Paste','-','Duplicate','Delete','-','Find & Select','Arrange','Insert','Text & Links','Advanced Editing']); // CHANGE
    assert.deepEqual(menus.view.filter(label=>!['Interface Zoom','Additional Commands'].includes(label)), ['Zoom In','Zoom Out','Fit Diagram','Fullscreen','-','Grid','-','Page Display']); // CHANGE
    for (const removed of ['Sidebar', 'Format', 'Layers', 'Tags', 'Ruler', 'Find/Replace', 'Outline', 'Minimap', 'Fullscreen']) assert.equal(menus.overflow.includes(removed), false, removed); // NEW
    assert.equal(menus.label, 'Shapes'); assert.match(menus.tooltip, /Shapes/); assert.equal(menus.icon, true); assert.equal(menus.breakpoint, '720'); // NEW
    await run('cleanupSmoke.button.click();void 0'); await until('liveTestUi.isShapesPanelVisible()!==cleanupSmoke.shapes', 'Shapes toolbar open'); // NEW
    assert.equal(await run('liveTestUi.currentMenu==null&&!document.querySelector("body>.mxPopupMenu")'), true); // NEW
    await run('cleanupSmoke.button.click();void 0'); await until('liveTestUi.isShapesPanelVisible()===cleanupSmoke.shapes', 'Shapes toolbar close'); // NEW
    await run(`liveTestUi.keyHandler.getFunction(new KeyboardEvent('keydown',{key:'O',keyCode:79,ctrlKey:true,shiftKey:true}))(new KeyboardEvent('keydown'));void 0`); // CHANGE: panel opening retains its separate native shortcut.
    assert.equal(await run('liveTestUi.actions.outlineWindow.window.isVisible()&&liveTestUi.actions.outlineWindow.window.title.textContent==="Minimap"'), true); // NEW
    await run(`liveTestUi.keyHandler.getFunction(new KeyboardEvent('keydown',{key:'O',keyCode:79,ctrlKey:true,shiftKey:true}))(new KeyboardEvent('keydown'));void 0`); // NEW: invoke the real existing shortcut binding.
    assert.equal(await run('liveTestUi.actions.outlineWindow.window.isVisible()'), false); // NEW
    await run(`liveTestUi.keyHandler.getFunction(new KeyboardEvent('keydown',{key:'O',keyCode:79,ctrlKey:true,shiftKey:true}))(new KeyboardEvent('keydown'));void 0`); // NEW
    assert.equal(await run('liveTestUi.actions.outlineWindow.window.isVisible()&&liveTestUi.actions.outlineWindow.window.title.textContent==="Minimap"'), true); // NEW
    await run('liveTestUi.actions.outlineWindow.window.setVisible(false);cleanupSmoke.activate("edit","Find/Replace","Find & Select");void 0'); // NEW
    assert.equal(await run('liveTestUi.findReplaceWindow.window.isVisible()'), true); // NEW
    await run('liveTestUi.findReplaceWindow.window.setVisible(false);void 0'); // NEW
    const visible = win.isVisible(); // NEW: the native fullscreen IPC deliberately targets the focused window.
    try { // NEW
        win.show(); win.focus(); // NEW
        await until('document.hasFocus()', 'desktop command focus'); // NEW
        await run('cleanupSmoke.activate("view","Fullscreen");void 0'); // NEW
        await until('liveTestUi.actions.get("fullscreen").isSelected()', 'desktop fullscreen entry'); assert.equal(win.isFullScreen(), true); // NEW
        await run('cleanupSmoke.activate("view","Fullscreen");void 0'); // NEW
        await until('!liveTestUi.actions.get("fullscreen").isSelected()', 'desktop fullscreen exit'); assert.equal(win.isFullScreen(), false); // NEW
        await until('innerWidth===cleanupSmoke.width&&innerHeight===cleanupSmoke.height', 'restored fullscreen viewport'); // NEW
    } finally { if (!visible) win.hide(); } // NEW
    await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))'); // CHANGE: settle native fullscreen-exit layout before comparing serialized presentation.
    assert.deepEqual(await run('({xml:cleanupSmoke.authoredXml()===cleanupSmoke.xml,modified:liveTestUi.getCurrentFile().isModified()===cleanupSmoke.modified,undo:liveTestUi.editor.undoManager.history.length===cleanupSmoke.undo,button:liveTestUi.toolbar.container.firstElementChild===cleanupSmoke.button,count:liveTestUi.toolbar.container.querySelectorAll("[data-trellis-shapes-toggle]").length})'), { xml: true, modified: true, undo: true, button: true, count: 1 }); // NEW
    await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))'); // NEW
    await run('delete window.cleanupSmoke;void 0'); console.log('UI_CLEANUP_PRODUCTION:passed'); // NEW
}; // NEW
