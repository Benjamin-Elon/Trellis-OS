const assert = require("node:assert/strict"); // NEW
const fs = require("node:fs"); // NEW
const path = require("node:path"); // NEW
const { app, BrowserWindow } = require("electron"); // NEW
const { referencePreload, installNativeReferenceService, initializeNativeGarden } = require('./native-reference-electron.cjs'); // CHANGE
const webapp = path.resolve(__dirname, "../../drawio/src/main/webapp"); // NEW
app.setPath("userData", fs.mkdtempSync(path.join(require("node:os").tmpdir(), "trellis-irrigation-preview-"))); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch("in-process-gpu"); // NEW

/** Compare rendered bounds with tolerance for SVG stroke and integer overlay positioning. */ // NEW
function assertBounds(actual, expected, label) { // NEW
    for (const key of ["x", "y", "width", "height"]) assert.ok(Math.abs(actual[key] - expected[key]) <= 1.1, label + " " + key + ": " + JSON.stringify({ actual, expected })); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    await installNativeReferenceService(); // CHANGE
    const win = new BrowserWindow({ show: false, width: 1600, height: 1100, webPreferences: { preload: referencePreload, sandbox: false, backgroundThrottling: false, offscreen: true } }); // CHANGE
    try { // NEW
        const host = path.join(app.getPath('userData'), 'host.html'); fs.writeFileSync(host, '<!doctype html><body style="margin:0"><div id="graph" style="position:absolute;inset:0;overflow:auto;background:#fff"></div></body>'); await win.loadFile(host); // CHANGE: use the application's secure file-origin crypto behavior.
        const run = script => win.webContents.executeJavaScript(script).catch(error => { throw new Error(error.message + "\nRenderer script:\n" + script, { cause: error }); }); // NEW
        await run("window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={grid:'0'};window.DOM_PURIFY_CONFIG={};window.Editor=function(){};window.EditorUi=function(){};void 0;"); // NEW
        for (const file of ["js/trellis-personal-preferences.js", "mxgraph/mxClient.js", "js/sanitizer/purify.min.js", "js/grapheditor/Graph.js"]) await run(fs.readFileSync(path.join(webapp, file), "utf8") + "\n;void 0;"); // NEW
        const temporaryGraphFactory = fs.readFileSync(path.join(webapp, "js/grapheditor/EditorUi.js"), "utf8").match(/EditorUi\.prototype\.createTemporaryGraph = function\(stylesheet\)[\s\S]*?\n};/)[0]; // NEW
        await run(temporaryGraphFactory + "\n;void 0;"); // NEW
        const stylesheet = fs.readFileSync(path.join(webapp, "styles/default.xml"), "utf8"); // NEW
        await run(` // NEW
            window.graph=new Graph(document.getElementById('graph'));graph.setHtmlLabels(true);graph.setGridEnabled(false); // NEW
            new mxCodec().decode(mxUtils.parseXml(${JSON.stringify(stylesheet)}).documentElement,graph.getStylesheet()); // NEW
            graph.isSpecialColor=()=>-1;graph.getCompositeParent=cell=>cell; // NEW
            window.nativeErrors=[];window.addEventListener('error',event=>nativeErrors.push(event.message)); // NEW
            window.actions=new Map();window.previewGraphs=[]; // NEW
            window.ui={editor:{graph},actions:{get:id=>actions.get(id),addAction(id,fn){const action={funct:fn};actions.set(id,action);return action;}}, // NEW
                createTemporaryGraph(stylesheet){const preview=EditorUi.prototype.createTemporaryGraph.call(this,stylesheet);previewGraphs.push(preview);return preview;}}; // NEW
            window.Draw={loadPlugin:callback=>callback(ui)}; // NEW
            window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); // NEW
            window.xml=attrs=>{const value=mxUtils.createXmlDocument().createElement('object');Object.entries(attrs).forEach(([key,text])=>value.setAttribute(key,String(text)));return value;}; // NEW
            window.click=(label,root=graph.container)=>{const button=[...root.querySelectorAll('button')].find(node=>node.textContent.trim()===label);if(!button)throw Error('Missing '+label);button.click();}; // NEW
            window.bounds=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}; // NEW
            window.serialized=()=>mxUtils.getXml(new mxCodec().encode(graph.model)); // NEW
            window.edits=[];graph.model.addListener(mxEvent.UNDO,(_sender,event)=>edits.push(event.getProperty('edit'))); // NEW
            void 0; // NEW
        `); // NEW
        await run(fs.readFileSync(path.join(webapp, "js/trellis-overlay-viewport.js"), "utf8") + "\n;TrellisOverlayViewport.install(graph);void 0;");
        await run(require('./fixture-source.cjs').pluginRuntime());
        await run(fs.readFileSync(path.join(webapp, "plugins/garden_planner_plugins/Garden_Irrigation_Planner.js"), "utf8") + "\n;void 0;"); // NEW
        await run(` // NEW
            window.api=graph.__trellisIrrigationPlanner; // NEW
            window.garden=graph.insertVertex(null,'garden',xml({garden_module:'1',label:'Garden',trellis_reference_pending:'1'}),80,60,1300,1000,'fillColor=#b9dda5;strokeColor=#333333;'); // CHANGE
            void 0; // CHANGE
        `); // CHANGE
        await initializeNativeGarden(win); // CHANGE: the catalog writer requires the garden's real reference owner.
        await run(` // CHANGE
            api.writeCatalog(garden,{items:[{id:'valve',name:'Orchard valve with two independently controlled outlets',category:'valve',stockState:'in_stock',cost:30,specs:{pressureLossPsi:1,maxFlowGpm:8}, // NEW
                connectors:{inputs:1,outputs:2,input:{type:'barb',nominalSize:'3/4'},output:{type:'barb',nominalSize:'3/4'}}}]}); // NEW
            void 0; // NEW
        `); // NEW
        await run(`(async()=>{const references=graph.__trellisReferences,base=references.read(garden),candidate=references.getDraft(garden).candidate;const request=references.submit(garden,garden,base,candidate);references.commit(await references.preview(garden,request.id,request.changes.filter(item=>!item.dependency).map(item=>item.entityId)));return true;})()`); // CHANGE: consume the fixture valve only after production owner review accepts its proposed definition.
        for (const scale of [0.5, 1, 1.95, 3]) { // NEW
            for (const mode of ["source", "part"]) { // NEW
                const before = await run(` // NEW
                    api.closeIrrigationMode();graph.setSelectionCell(garden);graph.view.scaleAndTranslate(${scale},17,23); // NEW
                    window.session=api.openIrrigationMode(garden,{preserveViewport:true,creationModelPoint:{x:300,y:210}}); // NEW
                    window.before=serialized();window.editsBefore=edits.length; // NEW
                    click(${JSON.stringify(mode === "source" ? "Create Source" : "Add Part")}); // NEW
                    ${mode === "source" ? `{const field=graph.container.querySelector('[data-trellis-quickstart="source-label"]');field.value='Orchard well serving the long northern growing beds';field.dispatchEvent(new Event('input',{bubbles:true}));}` : `{const shell=graph.container.querySelector('.trellis-irrigation-creation-preview-part');if(shell.textContent.trim()!=='Assembly')throw Error('Empty shell contains a placeholder row');const picker=graph.container.querySelector('.trellis-irrigation-add-part-picker');picker.value='valve';picker.dispatchEvent(new Event('change',{bubbles:true}));}`} // NEW
                    frames().then(()=>{ // NEW
                        const ghost=graph.container.querySelector('.trellis-irrigation-creation-preview'); // NEW
                        const preview=session.creationPreviewGraph,cells=preview.getDefaultParent().children; // NEW
                        window.previewAssembly=cells[0];window.previewRow=previewAssembly.children[0]; // NEW
                        const a=preview.view.getState(previewAssembly),r=preview.view.getState(previewRow); // NEW
                        window.ghostBounds=bounds(ghost); // NEW
                        window.badgeBounds=[...ghost.querySelectorAll('.trellis-irrigation-creation-preview-port')].map(bounds); // NEW
                        window.previewDrawing=ghost.querySelector('.trellis-irrigation-creation-preview-drawing'); // NEW
                        return {unchanged:serialized()===before,edits:edits.length-editsBefore,renderers:document.querySelectorAll('.trellis-irrigation-preview-renderer').length, // NEW
                            lane:{x:a.x,y:a.y,width:a.width,height:a.height},row:{x:r.x,y:r.y,width:r.width,height:r.height}, // NEW
                            ghost:ghostBounds,badges:badgeBounds,opacity:getComputedStyle(ghost).opacity, // NEW
                            shapeCount:previewDrawing.querySelectorAll('svg path,svg rect').length,htmlLabels:previewDrawing.querySelectorAll('foreignObject').length, // NEW
                            intercepts:[...ghost.querySelectorAll('*')].some(element=>getComputedStyle(element).pointerEvents!=='none')}; // NEW
                    }); // NEW
                `); // NEW
                assert.equal(before.unchanged, true); assert.equal(before.edits, 0); assert.equal(before.renderers, 1); // NEW
                assert.equal(before.opacity, "0.7"); assert.equal(before.intercepts, false); // NEW
                assert.ok(before.shapeCount >= 2); assert.ok(before.htmlLabels >= 2); // NEW
                assert.equal(before.badges.length, mode === "source" ? 1 : 3); // NEW
                if (scale === 1) {
                    const zoomed = await run(`(async () => {
                        const pane = graph.view.getDrawPane();
                        const ghost = previewDrawing.parentNode;
                        const original = bounds(previewDrawing.querySelector('svg path,svg rect'));
                        const transform = factor => {
                            pane.style.transformOrigin = "233px 149px";
                            pane.style.transform = factor === 1 ? "" : "scale(" + factor + ")";
                            graph.fireEvent(new mxEventObject("zoomPreview", "factor", factor));
                            return frames();
                        };
                        await transform(.65);
                        const hud = bounds(graph.container.querySelector('.trellis-irrigation-mode-hud'));
                        const preview = bounds(ghost);
                        if (Math.abs(hud.x + hud.width / 2 - preview.x - preview.width / 2) > 2)
                            throw Error('Irrigation controls drifted from the preview during zoom: ' + JSON.stringify({hud, preview}));
                        const shape = bounds(previewDrawing.querySelector('svg path,svg rect'));
                        const result = { scale: shape.width / original.width, width: bounds(ghost).width,
                            badges: [...ghost.querySelectorAll('.trellis-irrigation-creation-preview-port')].map(bounds) };
                        await transform(1);
                        return result;
                    })()`);
                    assert.ok(Math.abs(zoomed.scale - .65) < .01);
                    assert.ok(Math.abs(zoomed.width - before.ghost.width * .65) <= 1);
                    assert.equal(zoomed.badges.length, before.badges.length);
                    zoomed.badges.forEach((badge, i) => {
                        assert.equal(badge.width, before.badges[i].width);
                        assert.equal(badge.height, before.badges[i].height);
                    });
                }
                if (scale === 1.95) { // NEW
                    const folder = path.resolve(__dirname, "../../.test-artifacts/irrigation-preview"); // NEW
                    fs.mkdirSync(folder, { recursive: true }); // NEW
                    await run("new Promise(resolve=>setTimeout(resolve,150))"); // NEW: let the hidden window's compositor present the inspected frame.
                    fs.writeFileSync(path.join(folder, mode + "-ghost.png"), (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG()); // NEW
                } // NEW
                const committed = await run(` // NEW
                    ${mode === "source" ? "click('Commit Source');" : "click('Add Part',graph.container.querySelector('.trellis-irrigation-add-assembly-form'));"} // NEW
                    frames().then(()=>{ // NEW
                        const assembly=graph.getSelectionCell(),row=api.__test.firstAssemblyPart(assembly); // NEW
                        const a=graph.view.getState(assembly),r=graph.view.getState(row); // NEW
                        const container=graph.container.getBoundingClientRect(); // NEW
                        return {lane:{x:a.x,y:a.y,width:a.width,height:a.height},row:{x:r.x-a.x,y:r.y-a.y,width:r.width,height:r.height}, // NEW
                            screen:{x:container.x+a.x-graph.container.scrollLeft,y:container.y+a.y-graph.container.scrollTop,width:a.width,height:a.height}, // NEW
                            badges:[...graph.container.querySelectorAll('.trellis-irrigation-port-badge')].map(bounds), // NEW
                            renderers:document.querySelectorAll('.trellis-irrigation-preview-renderer').length,ghosts:graph.container.querySelectorAll('.trellis-irrigation-creation-preview').length,edits:edits.length-editsBefore}; // NEW
                    }); // NEW
                `); // NEW
                assertBounds(committed.row, before.row, mode + " row at " + scale); // NEW
                assertBounds({ x: 0, y: 0, width: committed.lane.width, height: committed.lane.height }, before.lane, mode + " lane at " + scale); // NEW
                assertBounds(committed.screen, before.ghost, mode + " placement at " + scale); // NEW
                assert.equal(committed.badges.length, before.badges.length); // NEW
                committed.badges.forEach((badge, index) => assertBounds(badge, before.badges[index], mode + " badge " + index + " at " + scale)); // NEW
                assert.equal(committed.renderers, 0); assert.equal(committed.ghosts, 0); assert.equal(committed.edits, 1); // NEW
                if (scale === 1.95) { // NEW
                    await run("new Promise(resolve=>setTimeout(resolve,150))"); // NEW
                    const image = (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG(); // NEW
                    const folder = path.resolve(__dirname, "../../.test-artifacts/irrigation-preview"); // NEW
                    assert.equal(image.equals(fs.readFileSync(path.join(folder, mode + "-ghost.png"))), false, "Review capture must show the committed frame"); // NEW
                    fs.writeFileSync(path.join(folder, mode + "-committed.png"), image); // NEW
                } // NEW
                await run("api.closeIrrigationMode();graph.removeCells(garden.children || []);void 0;"); // NEW
            } // NEW
        } // NEW
        const installation = await run(`(async () => {
            graph.view.scaleAndTranslate(1,17,23);
            const valve = api.readCatalog(garden).items.find(item => item.id === 'valve');
            const { assembly, partCell: part } = api.__test.createPartAssembly(garden, valve, { x: 200, y: 150 });
            api.writeCatalog(garden, { items: [{ ...valve, name: 'Unsent valve edit' }] });
            api.openIrrigationMode(garden, { preserveViewport: true });
            graph.setSelectionCell(assembly);
            await frames();
            const stock = () => api.readCatalog(garden).items.find(item => item.id === 'valve').stockQuantity;
            const draft = graph.__trellisReferences.getDraft(garden);
            const start = edits.length;
            click('Completed');
            await frames();
            const hud = graph.container.querySelector('.trellis-irrigation-mode-hud');
            const controls = ['Disassemble', 'Completed', 'Update stock', 'Dismiss'].map(label =>
                [...hud.querySelectorAll('button')].find(node => node.textContent === label));
            const fits = controls.every(node => node && node.scrollWidth <= node.clientWidth + 1 &&
                bounds(node).x >= bounds(hud).x && bounds(node).x + bounds(node).width <= bounds(hud).x + bounds(hud).width + 1);
            const completed = serialized();
            const xmlDoc = mxUtils.parseXml(completed);
            const reopened = new mxCodec(xmlDoc).decode(xmlDoc.documentElement);
            const saved = JSON.parse(reopened.getCell(part.id).getAttribute(api.attrs.INSTALLED_PARTS_JSON));
            const installed = stock();
            click('Disassemble');
            const returned = stock(), edit = edits.at(-1), count = edits.length - start;
            edit.undo();
            const restored = stock() === installed && part.getAttribute(api.attrs.PART_STATE) === 'completed' &&
                serialized() === completed;
            edit.redo();
            const result = { fits, count, installed, returned, restored, saved, redone: stock() === returned &&
                part.getAttribute(api.attrs.PART_STATE) === 'planned' && !part.getAttribute(api.attrs.INSTALLED_PARTS_JSON),
                sameDraft: draft === graph.__trellisReferences.getDraft(garden) };
            graph.setSelectionCell(assembly);
            click('Completed');
            graph.removeCells([assembly]);
            await frames();
            result.discarded = stock() === 0 && graph.container.textContent.includes('Parts discarded.');
            api.closeIrrigationMode();
            return result;
        })()`);
        assert.deepEqual(installation, { fits: true, count: 2, installed: 0, returned: 1, restored: true,
            saved: [{ partId: "valve", quantity: 1 }], redone: true, sameDraft: true, discarded: true });
        for (const file of ["Garden_Scheduler_Shared_Core.js", "Planting_Group.js"]) await run(fs.readFileSync(path.join(webapp, "plugins/garden_planner_plugins", file), "utf8") + "\n;void 0;"); // NEW: exercise actual growth badges alongside production irrigation controls.
        await run(` // NEW
            window.layeringAssembly=api.__test.createSourceAssembly(garden,'Well',{connectorType:'barb',nominalSize:'3/4',method:'drip',pipeConnection:true,usableFlowGpm:5,staticPressurePsi:45},{x:30,y:40}).assembly; // NEW
            window.layeringPlanting=graph.insertVertex(garden,'layering-growth',xml({tiler_group:'1',label:'Growth',sow_date:'2026-01-01',germ_date:'2026-01-11',harvest_start:'2026-01-31',harvest_end:'2026-02-10'}),40,300,240,150,'fillColor=none;'); // NEW
            /** Deliberately overlap a real badge with a control to test Chromium stacking and hit testing. */ // NEW
            window.overlapGrowthBadge=control=>{ // NEW
                const badge=graph.container.querySelector('[data-trellis-growth-badge="layering-growth"]'); // NEW
                if(!badge)throw Error('Production growth badge did not render'); // NEW
                control.scrollIntoView({block:'center',inline:'center'}); // NEW
                const target=control.getBoundingClientRect(),origin=badge.parentNode.getBoundingClientRect(),size=badge.getBoundingClientRect(); // NEW
                const point={x:target.left+target.width/2,y:target.top+target.height/2}; // NEW
                badge.style.left=(point.x-origin.left-size.width/2)+'px';badge.style.top=(point.y-origin.top-size.height/2)+'px'; // NEW
                const rect=badge.getBoundingClientRect(),hit=document.elementFromPoint(point.x,point.y); // NEW
                return {control,hit,overlaps:rect.left<=point.x&&rect.right>=point.x&&rect.top<=point.y&&rect.bottom>=point.y, // NEW
                    onTop:!!hit&&(hit===control||control.contains(hit)),annotationZ:getComputedStyle(badge.parentNode).zIndex, // NEW
                    controlZ:getComputedStyle(control.closest('.trellis-irrigation-control-layer')).zIndex,pointerEvents:getComputedStyle(control).pointerEvents}; // NEW
            };void 0; // NEW
        `); // NEW
        for (const scale of [0.5, 1, 1.95, 3]) { // NEW: include zoom, translation and the scrolling needed to reveal controls.
            const layering = await run(`(async()=>{ // NEW
                api.closeIrrigationMode();graph.view.scaleAndTranslate(${scale},17,23);graph.setSelectionCell(layeringAssembly);await frames(); // NEW
                graph.__trellisPlantingGroup.growth.refresh(); // NEW
                const entry=graph.container.querySelector('.trellis-irrigation-enter-mode'); // NEW
                const entryCheck=overlapGrowthBadge(entry); // NEW
                if(!entryCheck.onTop||!entryCheck.overlaps)throw Error('Entry button is behind growth: '+JSON.stringify({...entryCheck,control:undefined,hit:undefined})); // NEW
                entryCheck.hit.click();await frames();graph.__trellisPlantingGroup.growth.refresh(); // NEW
                const hud=graph.container.querySelector('.trellis-irrigation-mode-hud'); // NEW
                const exit=[...hud.querySelectorAll('button')].find(node=>node.textContent.trim()==='Exit'); // NEW
                const hudCheck=overlapGrowthBadge(exit); // NEW
                const checks={entryOnTop:entryCheck.onTop,hudOnTop:hudCheck.onTop,overlaps:hudCheck.overlaps, // NEW
                    annotationZ:hudCheck.annotationZ,controlZ:hudCheck.controlZ,entryPointerEvents:entryCheck.pointerEvents, // NEW
                    hudCount:graph.container.querySelectorAll('.trellis-irrigation-mode-hud').length,layerCount:graph.container.querySelectorAll('.trellis-irrigation-control-layer').length}; // NEW
                if(!hudCheck.onTop||!hudCheck.overlaps)throw Error('HUD is behind growth: '+JSON.stringify(checks)); // NEW
                hudCheck.hit.click();await frames();checks.exited=!api.isIrrigationModeActive()&&!hud.isConnected; // NEW
                graph.setSelectionCell(garden);await frames();checks.cleaned=graph.__trellisIrrigationControlLayer.children.length===0; // NEW
                return checks; // NEW
            })()`); // NEW
            for (const key of ['entryOnTop','hudOnTop','overlaps','exited','cleaned']) assert.equal(layering[key], true, JSON.stringify({ scale, layering })); // NEW
            assert.equal(layering.annotationZ, '10000');assert.equal(layering.controlZ, '10020');assert.equal(layering.entryPointerEvents, 'auto'); // NEW
            assert.equal(layering.hudCount, 1);assert.equal(layering.layerCount, 1); // NEW
        } // NEW
        await require("./irrigation-accuracy.cjs")(run);
        assert.deepEqual(await run("nativeErrors"), []); // NEW
        console.log("Native irrigation creation preview checks passed"); // NEW
    } finally { win.destroy(); } // NEW
}).then(() => app.quit()).catch(error => { console.error(error.stack || error); app.exit(1); }); // NEW
