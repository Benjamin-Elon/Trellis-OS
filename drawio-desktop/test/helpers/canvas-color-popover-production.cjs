/** Verify the real top-layer color picker inside the transformed, clipping Settings dialog. */ // NEW
const assert = require('node:assert/strict'); // NEW
module.exports = async function verifyCanvasColorPopover({ run, frames, win, screenshot }) { // NEW
    await run('window.beforeColorSettings=snapshot();TrellisSettings.open(ui,{tab:"preferences"})'); await frames(); // NEW
    await run(`(()=>{ // NEW
        window.colorPopover=document.querySelector('.trellis-canvas-color-popover'); // NEW
        window.lightTrigger=document.querySelector('[data-canvas-color-trigger=light]');window.midnightTrigger=document.querySelector('[data-canvas-color-trigger=midnight]'); // NEW
        window.colorHex=colorPopover.querySelector('input'); // NEW
        window.revealColorTrigger=trigger=>trigger.closest('section').scrollIntoView({block:'center'}); // NEW
        window.colorBounds=()=>{const r=colorPopover.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,open:colorPopover.matches(':popover-open'),hit:colorPopover.contains(document.elementFromPoint(r.left+5,r.top+5))};}; // NEW
        revealColorTrigger(midnightTrigger); // NEW
    })()`); await frames(); // NEW
    assert.equal(await run('document.querySelectorAll("[data-canvas-color-trigger]").length'), 2); // NEW
    assert.equal(await run('document.querySelectorAll(".trellis-settings-dialog input[type=color]").length'), 0); // NEW
    await screenshot('midnight-settings'); // NEW
    await run('midnightTrigger.click();void 0'); await frames(); // NEW
    function assertBounds(bounds) { // NEW
        assert.equal(bounds.open, true); assert.equal(bounds.hit, true, 'popover paints above the clipping dialog'); // NEW
        assert.ok(bounds.left >= 7 && bounds.top >= 7 && bounds.right <= bounds.width - 7 && bounds.bottom <= bounds.height - 7, JSON.stringify(bounds)); // NEW
    } // NEW
    async function assertPresetRows() { // NEW
        const swatches = await run('[...colorPopover.querySelectorAll(".trellis-canvas-swatch")].map(button=>{const r=button.getBoundingClientRect();return {name:button.getAttribute("aria-label"),top:r.top,left:r.left};})'); // NEW
        assert.deepEqual(swatches.map(swatch => swatch.name), ['White', 'Sage', 'Mint', 'Sky', 'Lavender', 'Peach', 'Midnight', 'Forest', 'Teal', 'Navy', 'Plum', 'Clay']); // NEW
        for (let row = 0; row < 2; row++) for (let column = 0; column < 6; column++) { // NEW
            assert.ok(Math.abs(swatches[row * 6 + column].top - swatches[row * 6].top) < 1); // NEW
            if (column) assert.ok(swatches[row * 6 + column].left > swatches[row * 6 + column - 1].left); // NEW
        } // NEW
        assert.ok(swatches[6].top > swatches[0].top); // NEW
    } // NEW
    assertBounds(await run('colorBounds()')); assert.equal(await run('document.activeElement===colorHex'), true); // NEW
    assert.deepEqual(await run('({hex:colorHex.value,title:colorPopover.querySelector("strong").textContent,night:theme.getNightMode()})'), { hex: '#485153', title: 'Midnight canvas color', night: true }); // NEW
    assert.deepEqual(await run('[...colorPopover.querySelectorAll(".trellis-canvas-swatch")].map(button=>getComputedStyle(button).backgroundColor)'), ['rgb(255, 255, 255)', 'rgb(220, 230, 204)', 'rgb(207, 231, 221)', 'rgb(213, 229, 242)', 'rgb(231, 220, 240)', 'rgb(240, 215, 195)', 'rgb(32, 39, 41)', 'rgb(36, 61, 48)', 'rgb(33, 64, 71)', 'rgb(38, 54, 77)', 'rgb(67, 47, 73)', 'rgb(75, 52, 46)']); await assertPresetRows(); // CHANGE
    await screenshot('midnight-color-popover'); // NEW
    for (const [name, background] of [['Forest', 'rgb(36, 61, 48)'], ['Teal', 'rgb(33, 64, 71)']]) { // NEW
        await run('colorPopover.querySelector("[aria-label=' + name + ']").click();void 0'); // NEW
        assert.deepEqual(await run('({background:getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor,label:getComputedStyle(g.view.getState(html).text.node.querySelector("span")).color,crop:paint("crop")})'), { background, label: 'rgb(237, 243, 241)', crop: 'rgb(134, 179, 91)' }); // NEW: colored canvases retain readable neutral labels without recoloring crop fills.
    } // NEW
    await run('colorPopover.querySelector("[aria-label=Peach]").click();void 0'); // CHANGE
    assert.equal(await run('theme.getCanvasColor("midnight")==="#f0d7c3"&&colorHex.value==="#f0d7c3"&&colorPopover.matches(":popover-open")'), true); // CHANGE

    // NEW: Drive the actual native hue/saturation control rather than substituting a picker event.
    const pad = await run('(()=>{const r=document.querySelector(".trellis-canvas-color-picker").firstElementChild.getBoundingClientRect();return {x:Math.round(r.left+70),y:Math.round(r.top+30)};})()'); // NEW
    for (const event of [{ type: 'mouseMove', ...pad }, { type: 'mouseDown', button: 'left', clickCount: 1, ...pad }, { type: 'mouseUp', button: 'left', clickCount: 1, ...pad }]) win.webContents.sendInputEvent(event); // NEW
    await frames(); assert.equal(await run('theme.getCanvasColor("midnight")!=="#f0d7c3"&&theme.getCanvasColor("midnight")===colorHex.value&&colorPopover.matches(":popover-open")'), true); // CHANGE
    await run('window.beforePartialColor=theme.getCanvasColor("midnight");colorHex.focus();colorHex.value="#12";colorHex.dispatchEvent(new Event("input"));theme.setNightMode(false);theme.setNightMode(true);void 0'); // NEW
    assert.equal(await run('colorHex.value==="#12"&&theme.getCanvasColor("midnight")===beforePartialColor&&document.activeElement===colorHex&&colorPopover.matches(":popover-open")'), true); // NEW
    assertBounds(await run('colorBounds()')); // NEW
    await run('colorHex.value="123abc";colorHex.dispatchEvent(new Event("input"));colorPopover.querySelector("[aria-label^=Reset]").click();void 0'); // CHANGE
    assert.equal(await run('theme.getCanvasColor("midnight")==="#202729"&&colorHex.value==="#202729"&&colorPopover.matches(":popover-open")'), true); // NEW
    await run('lightTrigger.click();void 0'); // NEW
    assert.equal(await run('midnightTrigger.getAttribute("aria-expanded")==="false"&&lightTrigger.getAttribute("aria-expanded")==="true"&&colorHex.value==="#ffffff"&&theme.getNightMode()'), true); // NEW
    await run('colorPopover.querySelector("[aria-label=Sage]").click();void 0'); // CHANGE
    assert.equal(await run('theme.getCanvasColor("light")==="#dce6cc"&&theme.getNightMode()&&getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor==="rgb(32, 39, 41)"'), true); // CHANGE
    await run('colorPopover.querySelector("[aria-label^=Close]").click();void 0'); // CHANGE
    assert.equal(await run('!colorPopover.matches(":popover-open")&&document.activeElement===lightTrigger'), true); // NEW
    await run('ui.hideDialog();void 0'); await frames(); // NEW
    assert.deepEqual(await run('snapshot()'), await run('beforeColorSettings')); // NEW

    // NEW: Native keyboard activation and Escape must dismiss only the popover on the first press.
    await run('TrellisSettings.open(ui,{tab:"preferences"})'); await frames(); // NEW
    await run('window.colorPopover=document.querySelector(".trellis-canvas-color-popover");window.lightTrigger=document.querySelector("[data-canvas-color-trigger=light]");window.midnightTrigger=document.querySelector("[data-canvas-color-trigger=midnight]");window.colorHex=colorPopover.querySelector("input");revealColorTrigger(midnightTrigger);void 0'); await frames(); // NEW
    await run('midnightTrigger.focus({preventScroll:true});void 0'); win.webContents.focus(); // NEW
    for (const event of [{ type: 'keyDown', keyCode: 'Return' }, { type: 'char', keyCode: '\r' }, { type: 'keyUp', keyCode: 'Return' }]) win.webContents.sendInputEvent(event); // NEW
    await frames(); assert.equal(await run('colorPopover.matches(":popover-open")'), true); // NEW
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' }); // NEW
    await frames(); assert.equal(await run('!colorPopover.matches(":popover-open")&&!!document.querySelector(".trellis-settings-dialog")&&document.activeElement===midnightTrigger'), true); // NEW
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' }); // NEW
    await frames(); assert.equal(await run('!document.querySelector(".trellis-settings-dialog")'), true); // NEW

    // NEW: Real modal scrolling, outside interaction and dismissal remove the top-layer surface.
    await run('TrellisSettings.open(ui,{tab:"preferences"})'); await frames(); // NEW
    await run('window.colorPopover=document.querySelector(".trellis-canvas-color-popover");window.midnightTrigger=document.querySelector("[data-canvas-color-trigger=midnight]");revealColorTrigger(midnightTrigger);void 0'); await frames(); // NEW
    await run('midnightTrigger.click();document.querySelector(".trellis-settings-title").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));void 0'); // NEW
    assert.equal(await run('!colorPopover.matches(":popover-open")&&!!document.querySelector(".trellis-settings-dialog")'), true); // NEW
    await run('midnightTrigger.click();document.querySelector(".trellis-settings-body").scrollTop+=30;void 0'); await frames(); // NEW
    assert.equal(await run('!colorPopover.matches(":popover-open")'), true); // NEW

    // NEW: Review both palettes, enlarged layout and actual right-edge clamping in a narrow native window.
    await run('theme.resetCanvasColor("light");theme.setNightMode(false);revealColorTrigger(midnightTrigger);void 0'); await frames(); // NEW
    await run('midnightTrigger.click();void 0'); await frames(); assertBounds(await run('colorBounds()')); await assertPresetRows(); await screenshot('light-color-popover'); // CHANGE
    await run('colorPopover.querySelector("[aria-label^=Close]").click();theme.setNightMode(true);void 0'); // CHANGE
    win.webContents.setZoomFactor(1.25); await frames(); await run('revealColorTrigger(midnightTrigger);void 0'); await frames(); // NEW
    await run('midnightTrigger.click();void 0'); await frames(); assertBounds(await run('colorBounds()')); await assertPresetRows(); await screenshot('midnight-color-popover-125'); // CHANGE
    await run('colorPopover.querySelector("[aria-label^=Close]").click();void 0'); win.webContents.setZoomFactor(1); win.setSize(720, 760); await frames(); // CHANGE
    await run('midnightTrigger.closest(".trellis-canvas-color-row").style.justifyContent="flex-end";revealColorTrigger(midnightTrigger);void 0'); await frames(); // NEW
    await run('midnightTrigger.click();void 0'); await frames(); assertBounds(await run('colorBounds()')); await assertPresetRows(); await screenshot('midnight-color-popover-edge'); // CHANGE
    await run('ui.hideDialog();void 0'); await frames(); assert.equal(await run('document.querySelectorAll(".trellis-canvas-color-popover").length'), 0); // NEW
    win.setSize(1280, 900); await frames(); await run('theme.resetCanvasColor("light");theme.resetCanvasColor("midnight");g.setSelectionCell(neutral);void 0'); // NEW
    console.log('CANVAS_COLOR_POPOVER:passed'); // NEW
}; // NEW
