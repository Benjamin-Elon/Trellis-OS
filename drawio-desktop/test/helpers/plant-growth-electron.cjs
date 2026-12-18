const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const root = path.resolve(__dirname, '../..'), webapp = path.join(root, 'drawio/src/main/webapp'); // NEW
app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); app.disableHardwareAcceleration(); // NEW
const profile = path.join(app.getPath('temp'), 'trellis-growth-preview-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // NEW

/** Verify real Chromium paint, toolbar clicks, selection, dragging and rotated badge placement. */ // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    try { // NEW
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><body style="margin:0;background:#f8fafc"><div class="geToolbarContainer" style="display:flex;height:42px;border-bottom:1px solid #ddd;padding:0 12px;box-sizing:border-box"><div id="main-toolbar" class="geToolbar"><button class="geButton" aria-label="View">View</button><input class="geButton geZoomInput" value="100%" aria-label="Zoom"></div><div class="geToolbarEnd" style="display:flex;flex-shrink:0;align-items:center;gap:8px"><button class="geButton">Benny</button><button class="geButton">Diagram 87.4 KiB · History 117.5 KiB</button><button class="geButton">History</button></div></div><div id="graph" style="position:relative;width:1180px;height:760px;overflow:auto"></div></body>')); // CHANGE: exercise canvas controls beside native zoom and existing right-hand actions.
        await win.webContents.insertCSS(fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8')); // NEW: inspect actual toolbar sizing, including at narrow widths.
        await win.webContents.executeJavaScript('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'js/trellis-personal-preferences.js'), 'utf8')); // NEW
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // NEW
        await win.webContents.executeJavaScript(` // NEW
            const NativeDate=Date; window.Date=class extends NativeDate { constructor(...args){super(...(args.length?args:[2026,0,21,12]));} }; // NEW
            window.graph=new mxGraph(document.getElementById('graph')); graph.isSpecialColor=()=>false; // NEW
            graph.convertValueToString=cell=>cell.value?.getAttribute?.('label')||''; // NEW
            window.undoManager=new mxUndoManager(); graph.model.addListener(mxEvent.UNDO,(_,event)=>undoManager.undoableEditHappened(event.getProperty('edit'))); // NEW
            window.ui={editor:Object.assign(new mxEventSource(),{graph,undoManager}),actions:{get:()=>null},getXmlFileData:()=>new mxCodec().encode(graph.model),getCurrentFile:()=>({getId:()=> 'growth-preview'}),hideDialog(){}}; // CHANGE: exercise production local-view and file-encoding hooks.
            ui.toolbar={container:document.getElementById('main-toolbar')}; // NEW: view checkboxes now belong to the zoom toolbar.
            window.Draw={loadPlugin:callback=>callback(ui)}; void 0; // NEW
        `); // NEW
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'js/trellis-local-view.js'), 'utf8')); // NEW
        await win.webContents.executeJavaScript(require('./fixture-source.cjs').pluginRuntime());
        for (const file of ['Garden_Scheduler_Shared_Core.js', 'Planting_Group.js', 'Garden_Dashboard.js', 'Vertex_Linking_Standalone.js']) await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', file), 'utf8')); // CHANGE: load the real link-visibility owner too.
        const result = await win.webContents.executeJavaScript(` // NEW
            (async()=>{ // NEW
                const xml=attrs=>{const node=mxUtils.createXmlDocument().createElement('object');for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);return node;}; // NEW
                const garden=graph.insertVertex(null,'garden',xml({garden_module:'1',label:'Growth estimates',current_year:'2026'}),100,115,1000,570,'module=1;fillColor=#eff6e8;strokeColor=#a3b18a;verticalAlign=top;fontSize=16;'); // NEW
                const group=(id,label,x,y,attrs={},angle=0)=>{const cell=graph.insertVertex(garden,id,xml({tiler_group:'1',label,plant_name:label,plant_abbr:'RAD',spacing_cm:'40',veg_diameter_cm:'40',sow_date:'2026-01-01',germ_date:'2026-01-11',harvest_start:'2026-01-31',harvest_end:'2026-02-10',...attrs}),x,y,240,150,'verticalAlign=top;fillColor=none;strokeColor=#9ca3af;rotation='+angle+';');USL.tiler.retileGroup(graph,cell);return cell;}; // NEW
                const growing=group('growing','Growing radishes',60,60), seed=group('seed','Indoor starts',370,60,{
                    method_id:'transplant.indoor',germ_date:'2026-01-26',transplant_date:'2026-02-10',harvest_start:'2026-02-20',harvest_end:'2026-02-28'
                });
                const harvest=group('harvest','Harvest window',680,60,{harvest_start:'2026-01-11',harvest_end:'2026-01-31'}); // NEW
                group('perennial','Establishing perennial',60,295,{perennial:'1',lifespan_start:'2025-12-02',days_maturity:'100'}); // NEW
                const rotated=group('rotated','Rotated planting',400,300,{},25); // NEW
                group('complete','Harvest complete',710,295,{sow_date:'2025-12-01',germ_date:'2025-12-11',harvest_start:'2026-01-01',harvest_end:'2026-01-11'}); // NEW
                graph.setSelectionCell(garden); await new Promise(resolve=>setTimeout(resolve,100)); // NEW
                const growth=graph.__trellisPlantingGroup.growth; growth.refresh(); // NEW
                const checkbox=document.querySelector('[data-trellis-current-growth]'); if(!checkbox)throw new Error('Current-growth checkbox did not mount'); // NEW
                const tile=graph.getChildVertices(growing).find(cell=>cell.getAttribute('plant_tiler')==='1'); // NEW
                const ellipses=()=>Array.from(graph.view.getState(tile).shape.node.querySelectorAll('ellipse')).filter(node=>node.getAttribute('visibility')!=='hidden'); // NEW
                const before=mxUtils.getXml(new mxCodec().encode(graph.model));undoManager.clear(); // NEW
                checkbox.click(); await new Promise(resolve=>requestAnimationFrame(resolve));growth.refresh(); const toggled=ellipses().length===2&&growth.getShowCurrentGrowth(garden); // NEW
                const unchanged=before===mxUtils.getXml(new mxCodec().encode(graph.model))&&undoManager.history.length===0; // NEW
                const initialBlack=ellipses().find(node=>node.getAttribute('stroke')==='#111827'), initialRadius=Number(initialBlack.getAttribute('rx')); // CHANGE
                const dashed=!!ellipses().find(node=>node.getAttribute('stroke')==='#2563eb')?.getAttribute('stroke-dasharray')&&!initialBlack.hasAttribute('stroke-dasharray'); // CHANGE
                checkbox.click();graph.setSelectionCell(growing);growth.refresh(); const groupOff=ellipses().length===1; // CHANGE
                graph.setSelectionCell(tile);growth.refresh(); const selected=ellipses().length===1; // CHANGE: selection cannot override an unchecked checkbox.
                graph.setSelectionCells([tile,seed]);growth.refresh(); const multiOff=[tile,graph.getChildVertices(seed).find(child=>child.getAttribute('plant_tiler')==='1')].every(child=>!graph.view.getState(child).shape.node.querySelector('ellipse[stroke="#2563eb"]')); // CHANGE
                const harvestSizePreserved=Number(ellipses()[0].getAttribute('rx'))===initialRadius; // CHANGE
                graph.setSelectionCell(tile);growth.refresh(); // CHANGE: verify dragging a current-growth circle with outlines disabled.
                const centerBefore=Number(ellipses().at(-1).getAttribute('cx'));graph.moveCells([tile],12,5);growth.refresh(); // NEW
                const moved=Math.abs(Number(ellipses().at(-1).getAttribute('cx'))-centerBefore-12)<1; // NEW
                graph.setSelectionCell(garden); await new Promise(resolve=>setTimeout(resolve,100)); checkbox.click();growth.refresh(); // NEW
                const allGroupsOutlined=[growing,seed,harvest,rotated].every(cell=>graph.getChildVertices(cell).filter(child=>child.getAttribute('plant_tiler')==='1').every(child=>graph.view.getState(child).shape.node.querySelector('ellipse[stroke="#2563eb"]')?.hasAttribute('stroke-dasharray'))); // CHANGE
                graph.setSelectionCell(growing);growth.refresh(); const checkedSelection=ellipses().length===2; graph.setSelectionCell(garden);growth.refresh(); // CHANGE
                const badge=document.querySelector('[data-trellis-growth-badge="rotated"]'), box=badge.getBoundingClientRect(), rotatedState=graph.view.getState(rotated), container=graph.container.getBoundingClientRect(),angle=25*Math.PI/180,dx=rotatedState.width/2-22,dy=-rotatedState.height/2+13;
                const expectedBadge={x:container.left-graph.container.scrollLeft+rotatedState.x+rotatedState.width/2+dx*Math.cos(angle)-dy*Math.sin(angle),y:container.top-graph.container.scrollTop+rotatedState.y+rotatedState.height/2+dx*Math.sin(angle)+dy*Math.cos(angle)}; // NEW: independently rotate the fixed-size control's logical header corner.
                const labelChecks=[]; // CHANGE: inspect live glyphs synchronously, before any scheduled growth refresh can mask a flash.
                graph.isHtmlLabel=cell=>String(graph.getCellStyle(cell).html)==='1'; // CHANGE: native style parsing may represent the flag as a number.
                for(const html of [0,1]) { // CHANGE
                    const measure=(name,cell)=>{ // CHANGE
                        const state=graph.view.getState(cell), text=state.text; // CHANGE
                        if((text.dialect===mxConstants.DIALECT_STRICTHTML)!==!!html)throw new Error('Label fixture did not use the requested dialect'); // CHANGE
                        const glyph=text.node.querySelector('text')||Array.from(text.node.querySelectorAll('div')).findLast(node=>!node.childElementCount); // CHANGE
                        const matrix=glyph.namespaceURI==='http://www.w3.org/2000/svg'?glyph.getScreenCTM():null; // CHANGE: SVG canvas fonts already include canvas scaling; HTML uses the native CSS scale.
                        const expected=Math.max(8,text.size*text.scale), actual=parseFloat(getComputedStyle(glyph).fontSize)*(matrix?Math.hypot(matrix.a,matrix.b):text.scale); // CHANGE
                        const glyphBounds=glyph.getBoundingClientRect(), circleBounds=state.shape.node.querySelector('ellipse[stroke="#111827"]').getBoundingClientRect(); // CHANGE
                        labelChecks.push({html,name,expected,actual,visible:getComputedStyle(text.node).visibility!=='hidden',centerError:Math.hypot(glyphBounds.x+glyphBounds.width/2-circleBounds.x-circleBounds.width/2,glyphBounds.y+glyphBounds.height/2-circleBounds.y-circleBounds.height/2)}); // CHANGE
                    }; // CHANGE
                    let seedTile=graph.getChildVertices(seed).find(cell=>cell.getAttribute('plant_tiler')==='1'); // CHANGE
                    graph.setCellStyles('html',String(html),[seedTile]); graph.refresh(seed); measure('initial native draw',seedTile); // CHANGE
                    graph.setSelectionCell(seed); measure('selection before animation frame',seedTile); // CHANGE
                    const growingTile=graph.getChildVertices(growing).find(cell=>cell.getAttribute('plant_tiler')==='1'); // CHANGE
                    graph.setCellStyles('html',String(html),[growingTile]); graph.refresh(growing); // CHANGE
                    const growingState=graph.view.getState(growingTile), growingText=growingState.text; // CHANGE
                    const growingGlyph=growingText.node.querySelector('text')||Array.from(growingText.node.querySelectorAll('div')).findLast(node=>!node.childElementCount); // CHANGE
                    const growingMatrix=growingGlyph.namespaceURI==='http://www.w3.org/2000/svg'?growingGlyph.getScreenCTM():null; // CHANGE
                    labelChecks.push({html,name:'stable harvest-sized label',expected:Math.max(8,growingText.size*growingText.scale),actual:parseFloat(getComputedStyle(growingGlyph).fontSize)*(growingMatrix?Math.hypot(growingMatrix.a,growingMatrix.b):growingText.scale),visible:getComputedStyle(growingText.node).visibility!=='hidden'}); // CHANGE
                    graph.refresh(seed); measure('forced redraw before animation frame',seedTile); // CHANGE
                    const preview=graph.__trellisBedTransforms.createPreview([], [seed]); preview.update(()=>({dx:5})); // CHANGE
                    graph.refresh(seed); // CHANGE: a native redraw during a preview must preserve the original's suppressed visibility.
                    preview.clear(); graph.refresh(seed); measure('preview cleanup',seedTile); // CHANGE
                    USL.tiler.setPlantingGroupDetail(seed,false); USL.tiler.setPlantingGroupDetail(seed,true); // CHANGE
                    seedTile=graph.getChildVertices(seed).find(cell=>cell.getAttribute('plant_tiler')==='1'); // CHANGE
                    graph.setCellStyles('html',String(html),[seedTile]); graph.refresh(seed); measure('LOD expansion before animation frame',seedTile); // CHANGE
                    graph.view.setScale(0.25); measure('minimum font at 25 percent zoom',seedTile); graph.view.setScale(1); // CHANGE
                    const state=graph.view.getState(seedTile), svg=document.createElementNS('http://www.w3.org/2000/svg','svg'); // CHANGE
                    state.text.paint(new mxSvgCanvas2D(svg)); const glyph=svg.querySelector('[font-size]')||Array.from(svg.querySelectorAll('div')).findLast(node=>node.style.fontSize); // CHANGE
                    if(!glyph||Math.abs(parseFloat(glyph.getAttribute('font-size')||glyph.style.fontSize)-state.text.size)>0.01)throw new Error('Export label lost its native font size'); // CHANGE
                } // CHANGE
                graph.setSelectionCell(garden); growth.refresh(); // CHANGE
                const pills=Array.from(document.querySelectorAll('[data-trellis-growth-badge]'),node=>({id:node.dataset.trellisGrowthBadge,text:node.textContent,title:node.title,accessible:node.getAttribute('aria-label'),width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height,fits:node.scrollWidth<=node.clientWidth})); // CHANGE: verify real Chromium text sizing and tooltip accessibility.
                const previewGeometry=[growing,seed,harvest].map(group=>{ // CHANGE: verify the swapped geometry in genuine Chromium artwork.
                    const tile=graph.getChildVertices(group).find(cell=>cell.getAttribute('plant_tiler')==='1'), state=graph.view.getState(tile); // CHANGE
                    const nodes=Array.from(state.shape.node.querySelectorAll('ellipse')).filter(node=>node.getAttribute('visibility')!=='hidden'); // CHANGE
                    const solid=nodes.find(node=>node.getAttribute('stroke')==='#111827'), blue=nodes.find(node=>node.getAttribute('stroke')==='#2563eb'); // CHANGE
                    return {stage:growth.estimate(group).stage,full:state.width,solid:Number(solid.getAttribute('rx'))*2,preview:Number(blue.getAttribute('rx'))*2,expected:state.width*Math.min(1,Math.max(Math.sqrt(growth.estimate(group).areaRatio),Math.min(4,state.width)/state.width)),blueLast:nodes.indexOf(blue)>nodes.indexOf(solid)}; // CHANGE
                }); // CHANGE
                const checks={previewGeometry,toggled,unchanged,selected,groupOff,multiOff,harvestSizePreserved,dashed,checkedSelection,moved,allGroupsOutlined,labelChecks,pills,gardenStyle:garden.style,selectedIds:graph.getSelectionCells().map(cell=>cell.id),checkboxDisabled:checkbox.disabled,checkboxChecked:checkbox.checked,outlineEnabled:growth.getShowCurrentGrowth(garden),ellipseCount:ellipses().length,badgeCount:document.querySelectorAll('[data-trellis-growth-badge]').length,badgeBounds:{width:box.width,height:box.height,centerX:box.left+box.width/2,centerY:box.top+box.height/2,expected:expectedBadge},rotatedBadgeVisible:box.width===40&&box.height===22&&Math.hypot(box.left+20-expectedBadge.x,box.top+11-expectedBadge.y)<1};
                return checks; // NEW
            })(); // NEW
        `); // NEW
        for (const key of ['toggled', 'unchanged', 'selected', 'groupOff', 'multiOff', 'harvestSizePreserved', 'dashed', 'checkedSelection', 'moved', 'allGroupsOutlined', 'rotatedBadgeVisible']) assert.equal(result[key], true, JSON.stringify(result)); // CHANGE
        for (const geometry of result.previewGeometry) { // CHANGE
            assert.ok(Math.abs(geometry.solid-geometry.full)<0.01, JSON.stringify(geometry)); // CHANGE
            assert.ok(Math.abs(geometry.preview-geometry.expected)<0.01, JSON.stringify(geometry)); assert.equal(geometry.blueLast,true); // CHANGE
        } // CHANGE
        assert.equal(result.badgeCount, 6); // NEW
        for (const pill of result.pills) { // CHANGE
            assert.equal(pill.width, ['seed', 'harvest'].includes(pill.id) ? 72 : 40); assert.equal(pill.height, 22); assert.equal(pill.fits, true, pill.id);
            assert.equal(pill.accessible, pill.title); assert.doesNotMatch(pill.title, /Basis:|Estimated for|not recorded yield/); // CHANGE
        } // CHANGE
        assert.deepEqual(result.pills.find(pill => pill.id === 'seed').title.split('\n').slice(0, 4), ['Transplant progress: 50%', 'In-bed growth: 0%', 'Scheduled transplant: 2026-02-10', 'Days until transplant: 20']);
        assert.deepEqual(result.pills.find(pill => pill.id === 'growing').title.split('\n').slice(0, 5), ['In-bed growth: 67%', 'Overall harvest readiness: 67%', 'Current stage: Growing · 50%', 'Days until harvest: 10', 'Days until completion: 20']);
        assert.equal(result.pills.find(pill => pill.id === 'harvest').text, '100% · 50%'); // CHANGE
        assert.deepEqual(result.pills.find(pill => pill.id === 'harvest').title.split('\n').slice(0, 3), ['In-bed growth: 100%', 'Harvest window: 50%', 'Days until completion: 10']);
        const complete = result.pills.find(pill => pill.id === 'complete'); // CHANGE
        assert.equal(complete.text, '100%'); assert.equal(complete.title, 'Completed'); assert.equal(complete.accessible, 'Completed'); // CHANGE
        for (const check of result.labelChecks) { assert.equal(check.visible, true, JSON.stringify(check)); assert.ok(Math.abs(check.actual-check.expected)<0.1, JSON.stringify(check)); if (check.centerError != null) assert.ok(check.centerError<2, JSON.stringify(check)); } // CHANGE: both dialects render centered text at the 8 px minimum before growth.refresh().
        assert.equal(result.checkboxDisabled, false); assert.equal(result.checkboxChecked, true); assert.equal(result.outlineEnabled, true); // NEW
        fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
        await win.webContents.executeJavaScript('graph.clearSelection();');
        for (const scale of [0.25, 0.5, 1, 2]) {
            const badges = await win.webContents.executeJavaScript(`(async () => {
                const scale = ${scale};
                document.querySelector('.geZoomInput').value = (scale * 100) + '%';
                // Center the garden at overview scales, then focus on the seed and harvest plantings.
                graph.view.scaleAndTranslate(scale, 580 / scale - (scale > 1 ? 745 : 600), 390 / scale - (scale > 1 ? 240 : 400));
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 180))));
                return Array.from(document.querySelectorAll('[data-trellis-growth-badge]'), node => {
                    const id = node.dataset.trellisGrowthBadge, box = node.getBoundingClientRect();
                    const title = graph.view.getState(graph.model.getCell(id)).text.node.getBoundingClientRect();
                    const overlaps = box.left < title.right && box.right > title.left && box.top < title.bottom && box.bottom > title.top;
                    const { backgroundColor, color } = getComputedStyle(node);
                    return { id, text: node.textContent, title: node.title, backgroundColor, color, width: box.width, height: box.height, overlaps, fits: node.scrollWidth <= node.clientWidth };
                });
            })()`);
            const image = await win.webContents.capturePage();
            fs.writeFileSync(path.join(root, 'test-results', 'plant-growth-zoom-' + scale * 100 + '.png'), image.toPNG());
            assert.equal(badges.length, 6);
            for (const badge of badges) {
                assert.equal(badge.overlaps, false, JSON.stringify({ scale, badge }));
                assert.equal(badge.fits, true, JSON.stringify({ scale, badge }));
                assert.equal(badge.title, result.pills.find(pill => pill.id === badge.id).title);
                if (scale === 0.25) assert.deepEqual([badge.width, badge.height, badge.text], [10, 10, '']);
            }
            const harvest = badges.find(badge => badge.id === 'harvest');
            assert.equal(harvest.text, scale < 0.5 ? '' : scale < 1 ? '100%' : '100% · 50%');
            const seed = badges.find(badge => badge.id === 'seed');
            assert.equal(seed.text, scale < 0.5 ? '' : scale < 1 ? '0%' : '50% · 0%');
            assert.equal(seed.backgroundColor, 'rgb(252, 185, 66)');
            assert.equal(seed.color, 'rgb(17, 24, 39)');
            assert.equal(badges.find(badge => badge.id === 'growing').backgroundColor, 'rgb(194, 232, 122)');
            assert.equal(harvest.backgroundColor, 'rgb(134, 239, 172)');
        }
        await win.webContents.executeJavaScript("graph.view.scaleAndTranslate(1, 0, 0); document.querySelector('.geZoomInput').value = '100%';");
        await win.webContents.executeJavaScript('graph.setSelectionCell(graph.model.getCell("rotated"));graph.__trellisPlantingGroup.overlay.syncSelection();graph.__trellisPlantingGroup.growth.refresh();new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 150))))'); // CHANGE: capture both upright controls on the rotated planting.
        const screenshot = await win.webContents.capturePage(); // NEW
        fs.writeFileSync(path.join(root, 'test-results/plant-growth-verified.png'), screenshot.toPNG());
        const toolbarLayout = async () => win.webContents.executeJavaScript(`(async()=>{const toolbar=document.querySelector('.geToolbar'),zoom=toolbar.querySelector('.geZoomInput'),wrap=toolbar.querySelector('[data-trellis-canvas-view-controls]'),end=document.querySelector('.geToolbarEnd');wrap.querySelector('button').blur();wrap.querySelector('button').focus();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const a=zoom.getBoundingClientRect(),b=wrap.getBoundingClientRect(),c=end.getBoundingClientRect();return{toolbar:toolbar.getBoundingClientRect().toJSON(),wrap:b.toJSON(),end:c.toJSON(),scrollLeft:toolbar.scrollLeft,clientWidth:toolbar.clientWidth,scrollWidth:toolbar.scrollWidth,overflow:getComputedStyle(toolbar).overflowX,disabled:wrap.querySelector('button').disabled,active:document.activeElement.outerHTML.slice(0,300),afterZoom:zoom.nextSibling===wrap,checkboxes:document.querySelector('[aria-label="Canvas view options"]').querySelectorAll('input[type=checkbox]').length,zoomWidth:a.width,controlsWidth:b.width,noOverlap:b.right<=c.left+1,withinWindow:c.right<=innerWidth};})()`); // CHANGE: focus the inline trigger so crowded controls must remain reachable without overlap.
        await win.webContents.executeJavaScript(`window.viewActions=new Map();ui.actions={get:key=>viewActions.get(key),addAction(key,funct){const action={funct,setToggleAction(){},setSelectedCallback(){}};viewActions.set(key,action);return action;}};void 0;`); // NEW: use the production attribution action through the actual dropdown.
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, 'js/trellis-object-attribution.js'), 'utf8')); // NEW
        await win.webContents.executeJavaScript('TrellisObjectAttribution.install(ui);new Promise(resolve=>setTimeout(resolve,100))'); // NEW: verify late installation enables the checkbox.
        const wideLayout = await toolbarLayout(); assert.equal(wideLayout.afterZoom, true); assert.equal(wideLayout.checkboxes, 6); assert.equal(wideLayout.noOverlap, true, JSON.stringify(wideLayout)); // CHANGE: include the current six personal canvas view options.
        win.setContentSize(800, 800); await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        const narrowLayout = await toolbarLayout(); assert.equal(narrowLayout.noOverlap, true, JSON.stringify(narrowLayout)); assert.equal(narrowLayout.withinWindow, true); assert.ok(narrowLayout.zoomWidth > 30 && narrowLayout.controlsWidth > 0); // NEW
        fs.writeFileSync(path.join(root, 'test-results/canvas-view-controls-narrow.png'), (await win.webContents.capturePage()).toPNG()); // NEW
        win.setContentSize(560, 800); await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        const crowdedLayout = await toolbarLayout(); assert.equal(crowdedLayout.noOverlap, true, JSON.stringify(crowdedLayout)); assert.equal(crowdedLayout.withinWindow, true); // NEW
        const reachable = await win.webContents.executeJavaScript(`(()=>{const popover=document.querySelector('[aria-label="Canvas view options"]');if(popover.hidden)document.querySelector('[data-trellis-canvas-view-controls] button').click();const input=document.querySelector('[data-trellis-show-authorship]');input.focus();const a=input.getBoundingClientRect(),b=popover.getBoundingClientRect();return !input.disabled&&input.checked&&!popover.hidden&&a.width>0&&a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom&&b.left>=0&&b.right<=innerWidth;})()`); assert.equal(reachable, true, 'the narrow dropdown must keep its focused authorship checkbox inside the viewport'); // CHANGE
        const authorshipSnapshot = () => win.webContents.executeJavaScript(`(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const input=document.querySelector('[data-trellis-show-authorship]');return{checked:input.checked,open:!input.closest('[role="dialog"]').hidden,xml:mxUtils.getXml(ui.getXmlFileData()),undo:undoManager.history.length,selection:graph.getSelectionCells().map(cell=>cell.id),badges:[...document.querySelectorAll('[data-trellis-attribution]')].map(node=>node.textContent)};})()`); // NEW: allow native keyboard events and scheduled view refreshes to finish before observing the result.
        const authorshipBefore = await authorshipSnapshot(); assert.equal(authorshipBefore.badges.length, 1); assert.match(authorshipBefore.badges[0], /Created by .*Last edited by /); // NEW
        fs.writeFileSync(path.join(root, 'test-results/canvas-view-options-authorship-narrow.png'), (await win.webContents.capturePage()).toPNG()); // NEW: retain the expanded view options for visual verification.
        win.webContents.focus(); // NEW: hidden renderer tests require native focus for keyboard dispatch.
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); win.webContents.sendInputEvent({ type: 'char', keyCode: ' ' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); // NEW
        const hiddenAuthorship = await authorshipSnapshot(); assert.equal(hiddenAuthorship.checked, false); assert.equal(hiddenAuthorship.open, true); assert.equal(hiddenAuthorship.badges.length, 0); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); win.webContents.sendInputEvent({ type: 'char', keyCode: ' ' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); // NEW
        const restoredAuthorship = await authorshipSnapshot(); assert.deepEqual(restoredAuthorship, authorshipBefore); assert.equal(hiddenAuthorship.xml, authorshipBefore.xml); assert.equal(hiddenAuthorship.undo, authorshipBefore.undo); assert.deepEqual(hiddenAuthorship.selection, authorshipBefore.selection); // NEW
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // NEW
        assert.equal((await authorshipSnapshot()).open, false); // NEW: wait for native Escape dispatch before checking focus restoration.
        assert.equal(await win.webContents.executeJavaScript(`document.querySelector('[aria-label="Canvas view options"]').hidden&&document.activeElement===document.querySelector('[data-trellis-canvas-view-controls] button')`), true); // NEW
        win.setContentSize(1200, 800); console.log('CANVAS_VIEW_RESULT: ' + JSON.stringify({ wideLayout, narrowLayout, crowdedLayout })); // NEW
        const drawing = await win.webContents.executeJavaScript(`(()=>{const before=mxUtils.getXml(ui.getXmlFileData());USL.tiler.setPlantingGroupDetail(graph.model.getCell('growing'),false);return{canonical:mxUtils.getXml(ui.getXmlFileData()),before,projection:graph.getExportVariables().__trellisPlantingProjection};})()`); // NEW
        assert.equal(drawing.canonical, drawing.before, 'folding before export cannot change editable diagram data'); // NEW
        const exportWindow = new BrowserWindow({ show: false, width: 1200, height: 1000, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
        try { // NEW
            await exportWindow.loadFile(path.join(webapp, 'export3.html')); // NEW
            await exportWindow.webContents.executeJavaScript('Editor.MathJaxRender=null;void 0;'); // NEW
            const options = { xml: '<mxfile><diagram id="page-a">' + drawing.canonical + '</diagram></mxfile>', format: 'png', scale: 1, border: 0, extras: JSON.stringify({ globalVars: { __trellisPlantingProjection: { 'page-a': drawing.projection[''] } } }) }; // NEW
            for (const format of ['png', 'pdf']) { // NEW
                options.format = format; if (format === 'pdf') Object.assign(options, { allPages: '1', pageWidth: 827, pageHeight: 1169, pageScale: 1 }); // NEW
                await exportWindow.webContents.executeJavaScript('window.exportGraph=render(' + JSON.stringify(options) + ');void 0;'); // NEW
                const painted = await exportWindow.webContents.executeJavaScript(`(()=>{const cell=exportGraph.model.getCell('growing'),children=exportGraph.getChildVertices(cell);return{collapsed:cell.getAttribute('lod_collapsed'),summaries:children.filter(child=>child.getAttribute('lod_summary')==='1').length,circles:children.filter(child=>child.getAttribute('plant_tiler')==='1').length,controls:document.querySelectorAll('.trellis-planting-detail-toggle').length};})()`); // NEW
                assert.deepEqual(painted, { collapsed: '1', summaries: 1, circles: 0, controls: 0 }, format + ' artwork uses current local planting detail'); // NEW
            } // NEW
            assert.equal(await win.webContents.executeJavaScript('mxUtils.getXml(ui.getXmlFileData())'), drawing.canonical); // NEW
            process.stdout.write('PLANTING_EXPORT_RESULT: PNG and PDF rendering preserve canonical editable data\n'); // NEW
        } finally { exportWindow.destroy(); } // NEW
        process.stdout.write('GROWTH_RESULT:' + JSON.stringify(result) + '\n'); // NEW
    } finally { win.destroy(); } // NEW
    app.quit(); // NEW
}).catch(error => { process.stderr.write(error.stack + '\n'); app.exit(1); }); // NEW
