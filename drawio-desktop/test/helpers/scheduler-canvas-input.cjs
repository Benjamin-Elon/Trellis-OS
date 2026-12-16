const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Use Chromium hit testing and pointer capture. Map and Aerial share this gesture
// installation. A camera spy keeps the graph fixed while we check for leaked input.
module.exports = async function schedulerInput(contents, run, phase) {
    const gestures = path.resolve(__dirname, '../../drawio/src/main/webapp/js/trellis-gestures.js');
    await run(fs.readFileSync(gestures, 'utf8'));
    await run(`
        window.inputLog = { moves: 0, taps: 0, captures: 0, doubles: 0, suppliers: 0 };
        window.TrellisInventories = { openExchange: () => inputLog.suppliers++ };
        f.graph.removeCells([f.crop, f.basil]);
        window.otherCrop = f.planting('other', {}, 800, 800);
        f.undoManager.clear();
        Object.assign(f.plants[1], {plant_name: 'Broad Bean', abbr: 'BBN'});
        window.beforeInput = f.snapshot();
        window.box = f.graph.container;
        box.addEventListener('gotpointercapture', e => { if (e.target === box) inputLog.captures++; });
        box.addEventListener('dblclick', () => inputLog.doubles++);
        const map = { getZoom: () => 10, unproject: p => p, jumpTo: () => inputLog.moves++ };
        window.diagramMode = false;
        window.diagramInput = TrellisGestures.install({box, graph: f.graph, enabled: () => diagramMode});
        window.mapInput = TrellisGestures.install({box, graph: f.graph, map, enabled: () => !diagramMode, onBlankTap: () => inputLog.taps++});
        window.session = () => f.owner().getSession();
        window.control = label => f.button(label, document);
        window.marker = stage => document.querySelector('[data-usl-lifecycle-stage=' + stage + ']');
        window.popup = () => document.querySelector('[data-scheduler-timing-popover]');
        f.openMode().then(() => true);
    `);
    const settle = () => run('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
    const until = async condition => {
        phase(condition);
        await run('f.waitFor(() => ' + condition + ')').catch(error => {
            throw new Error('Waiting for ' + condition, {cause:error});
        });
    };
    const point = async (expr, xRatio = .5) => {
        phase(expr);
        return run(`(() => {
            const el = ${expr};
            if (!el) throw Error('Missing ' + ${JSON.stringify(expr)});
            const r = el.getBoundingClientRect();
            const x = Math.round(r.left + r.width * ${xRatio}), y = Math.round(r.top + r.height / 2);
            const hit = document.elementFromPoint(x, y);
            if (!el.contains(hit)) throw Error('Unexpected target for ' + ${JSON.stringify(expr)} + ' at ' + [x,y,el.isConnected] + ': ' + hit?.outerHTML.slice(0,120));
            return {x,y};
        })()`);
    };
    const press = async (expr, count = 1, ratio = .5) => {
        const p = await point(expr, ratio);
        contents.sendInputEvent({type:'mouseMove', ...p});
        for (let i = 1; i <= count; i++) {
            contents.sendInputEvent({type:'mouseDown', button:'left', clickCount:i, ...p});
            contents.sendInputEvent({type:'mouseUp', button:'left', clickCount:i, ...p});
        }
        await settle();
    };
    const button = label => press('control(' + JSON.stringify(label) + ')');
    const open = async () => {
        await button('Schedule Planting');
        await until('f.editor() && !session().loading && session().fitted');
        await settle();
    };
    const confirm = async () => {
        await run('void f.owner().close()');
        await until('!!control("Keep editing")');
    };
    await until('!session().revealing && !session().revealPending');
    await open();
    assert.match(await run('session().preview.label'), /Broad Bean/);
    const key = keyCode => {
        contents.sendInputEvent({type:'keyDown', keyCode});
        contents.sendInputEvent({type:'keyUp', keyCode});
    };
    await run(`window.methodField = [...f.editor().querySelectorAll('select')].find(el=>el.offsetWidth && el.textContent.includes('Field direct sow'));void 0`);
    const checkDropdown = async ratio => {
        await run('methodField.blur()');
        await press('methodField',1,ratio);
        assert.ok(await run('document.activeElement === methodField'));
        if (await run("methodField.matches(':open')")) key('Escape');
        await settle();
    };
    for (const ratio of [.05,.5,.95]) await checkDropdown(ratio);
    // Pan the real graph underneath the field. Verify the cell at the click
    // coordinates independently of Chromium's DOM target.
    await run(`window.initialCamera = TrellisSchedulerCanvas.captureViewport(f.graph);
        window.underField = () => {
            const r = methodField.getBoundingClientRect(), b = box.getBoundingClientRect();
            return {x:Math.round(r.left+r.width*.05)-b.left, y:Math.round(r.top+r.height/2)-b.top};
        }; void 0`);
    const backgrounds = [['null', -100, -100], ['f.moduleCell', 100, 100], ['f.bed', 350, 350], ['otherCrop', 840, 850]];
    for (const scale of [.75, 1.25]) for (const [cell, x, y] of backgrounds) {
        await run(`(() => {
            const p = underField();
            const {left,top}=initialCamera;
            f.graph.view.scaleAndTranslate(${scale}, (p.x+left) / ${scale} - ${x}, (p.y+top) / ${scale} - ${y});
        })()`);
        await settle();
        assert.ok(await run(`f.graph.getCellAt(underField().x+box.scrollLeft,underField().y+box.scrollTop) === ${cell}`),cell);
        await checkDropdown(.05);
    }
    await run(`f.graph.view.scaleAndTranslate(initialCamera.scale,initialCamera.x,initialCamera.y);
        box.scrollLeft = initialCamera.left; box.scrollTop = initialCamera.top; void 0`);
    await settle();
    await press("f.editor().querySelector('details > summary')");
    await until('session().editor.bridge.tabsBody.scrollHeight > session().editor.bridge.tabsBody.clientHeight');
    const body = await point('session().editor.bridge.tabsBody');
    contents.sendInputEvent({type:'mouseWheel',...body,deltaX:0,deltaY:-90,canScroll:true});
    await until('session().editor.bridge.tabsBody.scrollTop > 0');
    await run("session().editor.bridge.tabsBody.scrollTop=0;void 0");
    await press("marker('SOW')");
    await until('popup()?.dataset.schedulerTimingPopover === "SOW"');
    const sow = await run('session().preview.startISO');
    const beforeStep = await run('Number(marker("SOW").dataset.timelinePercent)');
    const direction = sow.endsWith('-12-31') ? -1 : 1;
    await button(direction > 0 ? 'Next day' : 'Previous day');
    const next = new Date(Date.parse(sow) + direction * 86400000).toISOString().slice(0,10);
    await until(`(Number(marker("SOW").dataset.timelinePercent) - ${beforeStep}) * ${direction} > 0`);
    await press("f.button('Apply',popup())");
    await until('!popup()');
    await until('session().preview.startISO === ' + JSON.stringify(next));
    for (const stage of ['HARVEST_START', 'HARVEST_END']) {
        await press("marker('" + stage + "')");
        assert.equal(await run('popup()?.dataset.schedulerTimingPopover'), stage);
        await button('Close timing editor');
    }
    await button('Next season');
    await until('session().preview.seasonYear === 2027');
    await button('Previous season');
    await until('session().preview.seasonYear === 2026');
    await button('Supplier products');
    for (const action of ['Reset scheduling view','Move scheduler to the other side']) {
        await run('window.oldFit = session().fitted; void 0');
        await button(action);
        await until('session().fitted !== oldFit');
    }
    await until("session().side === 'right' && session().editor.column.getBoundingClientRect().left > innerWidth / 2");
    await press("marker('SOW')", 2);
    assert.equal(await run('!!popup()'), false);

    const debug = contents.debugger;
    debug.attach('1.3');
    try {
        await debug.sendCommand('Emulation.setTouchEmulationEnabled', {enabled:true});
        for (const diagram of [true, false]) {
            await run('diagramMode = ' + diagram);
            const camera = await run('TrellisSchedulerCanvas.captureViewport(f.graph)');
            const p = await point("marker('SOW')");
            await debug.sendCommand('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[p]});
            await debug.sendCommand('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
            await until('popup()?.dataset.schedulerTimingPopover === "SOW"');
            await button('Close timing editor');
            assert.deepEqual(await run('TrellisSchedulerCanvas.captureViewport(f.graph)'),camera);
        }
    } finally {
        await debug.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:false});
        debug.detach();
    }

    await confirm();
    await press("document.querySelector('.trellis-scheduling-shade')", 2, .05);
    await button('Keep editing');
    assert.equal(await run('!!f.editor() && !session().cancelChoice'), true);
    assert.equal(await run('session().preview.startISO'),next);
    await confirm();
    key('Escape');
    await until('f.editor() && !session().cancelChoice');
    await confirm();
    await button('Discard and continue');
    await until('!f.editor()');
    assert.equal(await run('f.snapshot() === beforeInput'), true);
    assert.deepEqual(await run('inputLog'), {moves:0,taps:0,captures:0,doubles:0,suppliers:1});

    await open();
    await press("f.button('Cancel',f.editor().querySelector('.usl-scheduler-footer'))");
    await until('!f.editor()');
    assert.equal(await run('f.snapshot() === beforeInput'), true);

    await open();
    await confirm();
    await button('Save and continue');
    await until('!f.editor()');
    assert.equal(await run('f.undoManager.history.length'), 1);
    assert.equal(await run('session().context.items.length'), 1);

    // Exercise an existing transplant and a direct save on the same bed.
    await run(`(() => {
        const plant = f.graph.model.getCell(session().selectedId);
        plant.setAttribute('method_id','transplant.indoor');
        plant.setAttribute('method_category_id','transplant');
        plant.setAttribute('sow_date','2026-10-17');
        plant.setAttribute('transplant_date','2026-10-24');
        plant.setAttribute('task_template_json', JSON.stringify({version:2, rules:[
            {id:'pick', title:'Pick harvest', startAnchorStage:'HARVEST_START', endMode:'anchor_range', endAnchorStage:'HARVEST_END'}
        ]}));
        f.plants[1].days_transplant = 7;
        return f.owner().open(plant,{action:'edit'}).then(()=>true);
    })()`);
    await until('marker("TRANSPLANT") && !session().loading');
    await press("marker('TRANSPLANT')");
    await until('popup()?.dataset.schedulerTimingPopover === "TRANSPLANT"');
    await button('Close timing editor');

    // Use native caret motion, clicks and key repeats in the two harvest counters.
    const counter = 'popup().querySelector("[data-timing-days]")';
    const checkCounter = async (value, caret) => {
        await settle();
        assert.deepEqual(await run(`(() => {
            const field = ${counter};
            return [field.value, field.selectionStart, document.activeElement === field];
        })()`), [value, caret, true]);
    };
    await press("marker('HARVEST_END')");
    await run(counter + '.select()');
    await contents.insertText('14');
    key('Home'); key('Right');
    await checkCounter('14', 1);
    key('Right'); key('Right');
    await checkCounter('15', 2);
    key('Left');
    await checkCounter('14', 0);
    await button('One day earlier');
    key('Right');
    await checkCounter('14', 2);
    contents.sendInputEvent({type:'keyDown',keyCode:'Right'});
    contents.sendInputEvent({type:'keyDown',keyCode:'Right',modifiers:['isAutoRepeat']});
    contents.sendInputEvent({type:'keyUp',keyCode:'Right'});
    key('Left'); key('Right'); key('Left');
    await checkCounter('15', 0);
    await until('/15 days/.test(marker("HARVEST_END").getAttribute("aria-label"))');
    await press(counter, 1, .05);
    key('Right');
    await checkCounter('15', 1);
    await run(counter + '.select()');
    await contents.insertText('1');
    await button('One day earlier');
    await checkCounter('0', 0);
    key('Left'); key('Right');
    await checkCounter('1', 1);
    await press("f.button('Cancel', popup())");

    await press("marker('HARVEST_START')");
    await button('One day later');
    key('Left');
    await checkCounter('0', 0);
    key('Left');
    await checkCounter('-1', 0);
    await until('popup().textContent.includes("1 day before predicted first harvest")');
    key('Right'); key('Right');
    await checkCounter('+1', 2);
    await until('popup().textContent.includes("1 day after predicted first harvest")');
    await press("f.button('Cancel', popup())");
    await button('Next season');
    await until('session().preview.seasonYear === 2027');
    await press("f.button('Save',f.editor().querySelector('.usl-scheduler-footer'))");
    await until('!f.editor()');
    assert.equal(await run('f.undoManager.history.length'), 2);
    assert.equal(await run('session().context.items.length'), 1);
    assert.deepEqual(await run('inputLog'), {moves:0,taps:0,captures:0,doubles:0,suppliers:1});

    await until('!session().returning');
    // The restored garden fills this fixture. Expose blank canvas using ordinary navigation.
    await run('f.graph.view.scaleAndTranslate(1,180,180); box.scrollTop=box.scrollLeft=0; void 0');
    await settle();
    // A drag on exposed background must still reach the camera.
    const blank = await run(`(() => {
        const r = box.getBoundingClientRect();
        for (let x=20; x<box.clientWidth-30; x+=30) for (let y=30; y<box.clientHeight-20; y+=30) {
            if (!document.elementFromPoint(x,y)?.closest('.trellis-scheduling-canvas') &&
                !f.graph.getCellAt(x-r.left+box.scrollLeft,y-r.top+box.scrollTop)) return {x,y};
        }
    })()`);
    assert.ok(blank);
    contents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...blank});
    contents.sendInputEvent({type:'mouseMove',button:'left',modifiers:['leftButton'],x:blank.x+20,y:blank.y});
    contents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:blank.x+20,y:blank.y});
    await until('inputLog.moves > 0');
    await run('diagramInput.dispose(); mapInput.dispose(); f.owner().dispose(); void 0');
};
