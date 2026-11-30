/** Verify the tabbed sidebar against real Format rendering, viewport layout and mouse gestures. */ // NEW
const assert = require('node:assert/strict'); // NEW
module.exports = async function verifyRightSidebar({ run, until, win }) { // NEW
    await until('!!liveTestUi.__trellisRightSidebar', 'persistent right sidebar'); // NEW
    const frames = () => run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))'); // NEW
    await run(`(()=>{const ui=liveTestUi,g=ui.editor.graph;window.sidebarXml=ui.getFileData();window.sidebarUndo=ui.editor.undoManager.history.length;window.sidebarCamera={scale:g.view.scale,x:g.view.translate.x,y:g.view.translate.y,left:ui.diagramContainer.scrollLeft,top:ui.diagramContainer.scrollTop};ui.__trellisRightSidebar.select('format');ui.__trellisRightSidebar.resize(280);})()`); // NEW
    await frames(); const initial = await run('({outer:Math.round(liveTestUi.formatContainer.getBoundingClientRect().width),content:Math.round(liveTestUi.format.container.getBoundingClientRect().width)})'); // NEW
    assert.equal(initial.outer, 280); assert.ok(initial.content > 240 && initial.content <= initial.outer); // NEW: account for native border widths without confusing remembered width with actual layout.
    await run(`document.getElementById('trellis-sidebar-tab-format').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));void 0`); // NEW
    await frames(); // NEW
    assert.deepEqual(await run(`(()=>{const ui=liveTestUi;ui.format.immediateRefresh();return {tab:ui.__trellisRightSidebar.state().activeTab,tabs:ui.formatContainer.querySelectorAll('[role=tab]').length,history:ui.formatContainer.textContent.includes('ChangeMap History'),focused:document.activeElement.id,button:!!document.querySelector('.trellis-changemap-history-button')};})()`), // NEW
        { tab: 'history', tabs: 2, history: true, focused: 'trellis-sidebar-tab-history', button: false }); // NEW
    const bounds = await run(`(()=>{const r=liveTestUi.formatContainer.querySelector('[role=separator]').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+80)};})()`); // NEW
    win.webContents.sendInputEvent({ type: 'mouseMove', ...bounds }); // NEW
    win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...bounds }); // NEW
    win.webContents.sendInputEvent({ type: 'mouseMove', x: bounds.x - 70, y: bounds.y, movementX: -70, movementY: 0 }); // NEW
    win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: bounds.x - 70, y: bounds.y }); // NEW
    await until('liveTestUi.formatWidth===410', 'History mouse resize'); await frames(); // NEW
    assert.equal(await run('Math.round(liveTestUi.formatContainer.getBoundingClientRect().width)'), 410); // NEW
    await run('liveTestUi.actions.get("format").funct();void 0'); await frames(); // NEW
    assert.equal(await run('liveTestUi.formatWidth'), 0); // NEW
    await run('liveTestUi.__trellisRightSidebar.restore();liveTestUi.actions.get("format").funct();void 0'); await frames(); // NEW
    assert.equal(await run('liveTestUi.formatWidth'), 410); // NEW
    await run('document.getElementById("trellis-sidebar-tab-format").click();void 0'); await frames(); // NEW
    assert.equal(await run('liveTestUi.formatWidth'), 280); // NEW
    assert.equal(await run('liveTestUi.format.container.offsetWidth>0&&!!liveTestUi.format.container.querySelector(".geFormatTitle")'), true); // NEW
    assert.deepEqual(await run(`(()=>{const ui=liveTestUi,g=ui.editor.graph,c=sidebarCamera;return {xml:ui.getFileData()===sidebarXml,undo:ui.editor.undoManager.history.length===sidebarUndo,scale:g.view.scale===c.scale,x:g.view.translate.x===c.x,y:g.view.translate.y===c.y,left:ui.diagramContainer.scrollLeft===c.left,top:ui.diagramContainer.scrollTop===c.top};})()`), // NEW
        { xml: true, undo: true, scale: true, x: true, y: true, left: true, top: true }); // NEW
    if (process.env.TRELLIS_SIDEBAR_SCREENSHOT) require('node:fs').writeFileSync(process.env.TRELLIS_SIDEBAR_SCREENSHOT, (await win.webContents.capturePage()).toPNG()); // NEW
    console.log('RIGHT_SIDEBAR_PRODUCTION:passed'); // NEW
}; // NEW
