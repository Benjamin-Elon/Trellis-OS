const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

// Exercise real plugin installs against the production App, using the native fast
// zoom preview before graph.view.scale has changed.
module.exports = async function verifyDiagram(win, run, webapp) {
    const folder = path.resolve(__dirname, '../../.test-artifacts/diagram-overlay-zoom');
    fs.mkdirSync(folder, { recursive: true });
    const capture = async name => fs.writeFileSync(path.join(folder, name + '.png'), (await win.webContents.capturePage()).toPNG());
    await run('graph.clearSelection();graph.removeCells([board]);frames()');
    for (const plugin of ['Garden_Scale', 'Garden_Beds', 'Planting_Group', 'Vertex_Linking_Standalone', 'Deep_Click_Through']) {
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', plugin + '.js'), 'utf8') + '\n;void 0');
    }
    await run(`
        window.viewport=graph.__trellisOverlayViewport;
        if(viewport!==TrellisOverlayViewport.install(graph)||viewport!==graph.__trellisTaskUi.overlayViewport)throw Error('Duplicate overlay viewport');
        window.xml=attrs=>{const node=mxUtils.createXmlDocument().createElement('object');for(const [key,value]of Object.entries(attrs))node.setAttribute(key,value);return node};
        window.garden=graph.insertVertex(null,'zoom-garden',xml({garden_module:'1',label:'Garden'}),10,10,925,605,'module=1;fillColor=#eff6e8;');
        window.bed=graph.insertVertex(garden,'zoom-bed',xml({garden_bed:'1',label:'Test bed',linkedTo:'zoom-other'}),290,120,190,140,'fillColor=#81c784;');
        window.other=graph.insertVertex(garden,'zoom-other',xml({label:'Linked object'}),660,260,140,90,'fillColor=#ffe082;');
        graph.view.scaleAndTranslate(1,0,0);
        graph.setSelectionCell(bed);
        graph.view.validate();
        window.centerDiagram=()=>{
            const state=graph.view.getState(garden);
            graph.container.scrollLeft=state.x-10;
            graph.container.scrollTop=state.y-20;
        };
        centerDiagram();
        frames();
    `);
    await run(`
        window.preview=graph.__trellisPlantingGroup.preview.render('zoom-test',{rows:[{
           cellId:'draft',rect:{x:300,y:370,width:190,height:115},rotationDeg:12,label:'Draft',circles:[{x:400,y:430,r:12,label:'A'}]
        }]});
        window.outline=viewport.highlight(new mxCellHighlight(graph,'#2563eb',4));
        outline.highlight(graph.view.getState(other));
        window.probe=()=>{
            const panel=graph.container.querySelector('.trellis-bed-conditions-overlay');
            const chip=graph.container.querySelector('[data-trellis-dimensions="zoom-bed"]');
            const shape=cellRect(bed), target=cellRect(other);
            const actions = [...graph.container.querySelectorAll('button')].find(n=>n.textContent==='Enter Allocation Mode');
            if (!actions || rect(actions.parentNode).bottom > rect(chip).top) throw Error('Missing bed controls or obscured dimension label');
            const line=[...graph.container.querySelectorAll('.trellis-diagram-guides *')].find(n=>n.__manualLinkMeta && n.querySelector('path'));
            if (!line || !panel || !chip) throw Error('Missing active overlays '+JSON.stringify({panel:!!panel,chip:!!chip,line:!!line}));
            const link=rect(line), circle=rect(preview.querySelector('.manual-link-spacing-preview-plant'));
            const center=r=>r.left+r.width/2;
            return {width:rect(panel).width, chip:rect(chip).height,
                gap:shape.left-rect(panel).right, vertical:rect(panel).top+rect(panel).height/2-shape.top-shape.height/2,
                center:center(rect(chip))-center(shape),offset:rect(chip).top-shape.bottom,
                outline:center(rect(outline.shape.node))-center(target),
                start:link.left-shape.right, end:link.right-target.left,
                shapeWidth:shape.width,
                ratio:circle.width/shape.width,circle:(center(circle)-shape.left)/shape.width,
                connected:preview.isConnected, visible:line.parentNode!==graph.view.getOverlayPane() && getComputedStyle(line.parentNode).opacity==='1'};
        };
        window.serializeDiagram=()=>mxUtils.getXml(new mxCodec().encode(graph.model));
        frames();
    `);
    const base = await run('probe()'), xml = await run('serializeDiagram()');
    assert.ok(base.width > 50 && base.chip > 0 && base.ratio > 0, JSON.stringify(base));
    async function verify(stage) {
        const m = await run('probe()');
        for (const key of ['width','chip','gap','vertical','center','offset','outline','start','end','ratio','circle']) {
            const tolerance = ['width','chip'].includes(key) ? 1 : ['ratio','circle'].includes(key) ? 2 / m.shapeWidth : 2;
            assert.ok(Math.abs(m[key]-base[key])<=tolerance, stage+' '+key+': '+JSON.stringify({base,m}));
        }
        assert.ok(m.visible && m.connected);
        assert.ok(Math.abs(m.start) <= 2 && Math.abs(m.end) <= 2, 'Link endpoints detached from their objects');
        assert.equal(await run('graph.getSelectionCell() === bed'), true);
        if (stage === 'preview') assert.equal(await run('Number(graph.view.getOverlayPane().style.opacity)'), 0);
        if (stage === 'after') assert.equal(await run('getComputedStyle(graph.view.getOverlayPane()).opacity'), '1');
        assert.equal(await run('serializeDiagram()'), xml);
        await capture(stage);
    }
    await verify('before');
    await run('graph.lazyZoom(false,true,-1,1.4);frames()');
    assert.match(await run('pane.style.transform'), /scale/);
    await verify('preview');
    await run('window.committed=waitForCommit();graph.lazyZoom(false,true,0,1.1);committed.then(frames)');
    await verify('after');
    await run('graph.view.scaleAndTranslate(1.2,200,160);centerDiagram();frames()');
    await verify('pinch');
    await run('outline.destroy();graph.clearSelection();graph.removeCells([garden]);frames()');
    await run(require('./fixture-source.cjs').pluginRuntime());
    await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Modules_Standalone.js'), 'utf8') + '\n;void 0');
    const point = await run(`(() => {
        const r = rect(graph.container);
        return { x:Math.floor(r.left + graph.container.clientWidth - 60), y:Math.round(r.top + 100) };
    })()`);
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({type, ...point, button:'left', clickCount:1});
    await run('frames()');
    const creation = await run(`(() => {
        const panel = graph.container.querySelector('.trellis-root-module-overlay');
        const r = rect(panel);
        return { left:r.left, right:r.right, edge:rect(graph.container).right,
            reachable:panel.contains(document.elementFromPoint(r.left + 15, r.top + 15)) };
    })()`);
    assert.ok(Math.abs(creation.left - point.x - 8) < 2 && creation.right > creation.edge && creation.reachable, JSON.stringify(creation));
    assert.deepEqual(await run('errors'), []);
    assert.equal(await run(`(()=>{
        graph.lazyZoom(false,true,-1,1.25);
        graph.destroy();
        return !graph.__trellisOverlayViewport && !document.querySelector('.trellis-diagram-guides');
    })()`), true);
};
