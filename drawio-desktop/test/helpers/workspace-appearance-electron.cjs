/** Isolated Chromium fixture: use real App, graph renderers and output builders without the user's desktop profile. */ // NEW
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'), output = path.resolve(__dirname, '../../.test-artifacts/workspace-appearance'); // NEW
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-appearance-')); app.setPath('userData', profile); // NEW
console.log('WORKSPACE_APPEARANCE_PROFILE:', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('WORKSPACE_APPEARANCE: timed out'); app.exit(1); }, 120000); // CHANGE: include real picker gestures, keyboard dismissal and multiple viewport screenshots.
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('RENDERER:', event.message); }); // NEW
    const run = source => win.webContents.executeJavaScript(source, true).catch(error => { console.error('Renderer expression:', source.slice(0, 400)); throw error; }); // CHANGE
    const load = name => run(fs.readFileSync(path.join(webapp, name), 'utf8') + '\n;void 0;'); // NEW
    const frames = () => run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
    async function until(source) { const deadline = Date.now() + 10000; while (!await run(source)) { if (Date.now() > deadline) throw Error('Unsettled editor: ' + source); await new Promise(resolve => setTimeout(resolve, 30)); } } // NEW
    const screenshot = async name => { await frames(); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG()); }; // NEW
    try { // NEW
        fs.mkdirSync(output, { recursive: true }); // NEW
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><body class="geEditor" style="margin:0"></body></html>')); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={embed:"1",offline:"1"};window.fixtureUuid=0;crypto.randomUUID??=()=>"10000000-1000-4000-8000-"+(++fixtureUuid).toString(16).padStart(12,"0");void 0'); // NEW: data-URL fixtures lack secure-context randomUUID; the shipped file-origin editor supplies it.
        await load('js/trellis-personal-preferences.js'); await load('js/app.min.js'); await load('js/trellis-local-view.js'); // NEW
        await run('mxResources.parse(' + JSON.stringify(fs.readFileSync(path.join(webapp, 'resources/dia.txt'), 'utf8')) + ');void 0'); // NEW
        const css = fs.readFileSync(path.join(webapp, 'mxgraph/css/common.css'), 'utf8') + '\n' + fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8'); // NEW
        await run('const style=document.createElement("style");style.textContent=' + JSON.stringify(css) + ';document.head.appendChild(style);window.ui=new App();window.Draw={loadPlugin:callback=>callback(ui)};void 0'); // NEW
        await run('ui.fileLoaded(new LocalFile(ui,' + JSON.stringify('<mxfile><diagram id="appearance" name="Kitchen Garden"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>') + ',"Appearance.drawio"));void 0'); // NEW
        await load('plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'); await load('js/trellis-settings.js'); // NEW
        await until('!ui.isShapesPanelVisible()&&!ui.sidebarContainer.style.transition'); await frames(); // NEW
        await run(`(()=>{ // NEW
            window.g=ui.editor.graph; window.theme=Trellis.ui.dialogTheme; g.setGridEnabled(true); // NEW
            const parent=g.getDefaultParent(); g.model.beginUpdate(); // NEW
            try { // NEW
                window.neutral=g.insertVertex(parent,'neutral','Neutral bed',80,80,210,120,'fillColor=#ffffff;strokeColor=#000000;fontColor=#000000;'); // NEW
                window.crop=g.insertVertex(parent,'crop','Green bed',340,80,210,120,'fillColor=#86b35b;strokeColor=#000000;fontColor=#000000;'); // NEW
                window.html=g.insertVertex(parent,'html','<span style="color:#000000">HTML label</span> <span style="color:#b91c1c">Red annotation</span>',80,260,470,70,'html=1;fillColor=none;strokeColor=none;fontColor=#000000;'); // NEW
                window.black=g.insertVertex(parent,'black','White on black',80,390,210,100,'fillColor=#000000;strokeColor=#ffffff;fontColor=#ffffff;'); // NEW
                g.insertVertex(parent,'alpha','Transparent color',340,390,210,100,'fillColor=#86b35b;opacity=40;fontColor=#000000;'); // NEW
            } finally { g.model.endUpdate(); } // NEW
            g.clearSelection(); ui.actions.get('fitWindow').funct(); g.setSelectionCell(neutral); ui.editor.undoManager.clear(); // NEW
            window.snapshot=()=>({xml:ui.getFileData(),undo:ui.editor.undoManager.history.length,modified:ui.getCurrentFile().isModified(),selection:g.getSelectionCells().map(c=>c.id),scale:g.view.scale,x:g.view.translate.x,y:g.view.translate.y,left:g.container.scrollLeft,top:g.container.scrollTop}); // NEW
            window.svg=()=>mxUtils.getXml(g.getSvg('#ffffff')); // NEW
            window.raster=()=>new Promise((resolve,reject)=>ui.editor.exportToCanvas(c=>resolve(c.toDataURL()),null,null,'#ffffff',reject,null,true,1,false)); // NEW
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{}});window.ClipboardItem=function(){}; // NEW: the native clipboard builder runs against an inert fixture boundary.
            window.clipboardSvg=()=>{let data;const original=ui.writeImageToClipboard;ui.writeImageToClipboard=url=>{data=url;};try{ui.copySvg([],'authored',1);return data;}finally{ui.writeImageToClipboard=original;}}; // NEW
            window.previewSvg=()=>ui.getEmbeddedSvg('authored',g,null,true,null,null,null,false); // CHANGE
            window.pdfRequest=()=>JSON.stringify(ui.downloadRequestBuilder('Garden.pdf','pdf',true,true,false,true,1,0,true,false)); // NEW
            window.printDocument=()=>{const preview=new mxPrintPreview(g);preview.printBackgroundImage=true;const target=document.implementation.createHTMLDocument('print');preview.open('',{document:target,focus(){},print(){}},false,false);return target.documentElement.outerHTML;}; // NEW
            window.paint=id=>{const s=g.view.getState(g.model.getCell(id)), path=[...s.shape.node.querySelectorAll('path,rect,ellipse')].find(n=>n.getAttribute('fill')&&n.getAttribute('fill')!=='none');return path&&getComputedStyle(path).fill;}; // NEW
            window.original=snapshot(); window.originalSvg=svg(); // NEW
        })()`); // NEW
        await frames(); await run('window.original=snapshot();window.originalSvg=svg();void 0'); // NEW
        const originalPng = await run('raster()'), originalPrint = await run('printDocument()'), originalClipboard = await run('clipboardSvg()'), originalPreview = await run('previewSvg()'), originalPdf = await run('pdfRequest()'); // CHANGE
        assert.match(originalClipboard, /^data:image\/svg\+xml/); // NEW
        console.log('WORKSPACE_OUTPUT_BASELINE:passed'); // NEW
        await screenshot('light'); // NEW
        await run('theme.setNightMode(true);void 0'); await frames(); // NEW
        assert.deepEqual(await run('snapshot()'), await run('original')); // NEW
        const midnight = await run(`({dark:Editor.isDarkMode(),color:getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor,fill:paint('neutral'),crop:paint('crop'),html:getComputedStyle(g.view.getState(html).text.node.querySelector('span')).color,red:getComputedStyle(g.view.getState(html).text.node.querySelectorAll('span')[1]).color,menu:getComputedStyle(ui.menubar.container).backgroundColor})`); // NEW
        assert.equal(midnight.dark, true); assert.equal(midnight.color, 'rgb(32, 39, 41)'); assert.equal(midnight.fill, 'rgb(42, 51, 53)'); assert.equal(midnight.crop, 'rgb(134, 179, 91)'); // NEW
        assert.equal(midnight.html, 'rgb(237, 243, 241)'); assert.equal(midnight.red, 'rgb(185, 28, 28)'); // NEW
        assert.equal(await run('svg()===originalSvg'), true); assert.equal(await run('raster()'), originalPng); // NEW
        assert.equal(await run('clipboardSvg()'), originalClipboard); assert.equal(await run('previewSvg()'), originalPreview); // NEW
        assert.equal(await run('pdfRequest()'), originalPdf); // NEW
        console.log('WORKSPACE_OUTPUT_COMPARISON:passed'); // NEW
        await run(`window.appearanceMenu=new mxPopupMenu(menu=>ui.menus.get('view').funct(menu));appearanceMenu.showDisabled=true;appearanceMenu.popup(36,85,null,null);void 0`); // NEW
        assert.equal(await run('getComputedStyle(appearanceMenu.div).backgroundColor'), 'rgb(42, 51, 53)'); await screenshot('midnight-menu'); // NEW
        await run('appearanceMenu.destroy();void 0'); // NEW
        await run('g.popupMenuHandler.popup(40,90,neutral,new MouseEvent("contextmenu"));void 0'); // NEW
        assert.equal(await run('getComputedStyle(g.popupMenuHandler.div).backgroundColor'), 'rgb(42, 51, 53)'); await run('g.popupMenuHandler.hideMenu();void 0'); // NEW

        // NEW: Personal picks follow their theme and background brightness, including a dark light-mode canvas.
        await run('theme.setCanvasColor("midnight","#485153");void 0'); assert.equal(await run('getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor'), 'rgb(72, 81, 83)'); // NEW
        await run('theme.setCanvasColor("light","#272521");theme.setNightMode(false);void 0'); assert.equal(await run('paint("neutral")'), 'rgb(42, 51, 53)'); // NEW
        await run('theme.resetCanvasColor("light");theme.resetCanvasColor("midnight");theme.setNightMode(true);ui.setDarkMode(false);void 0'); assert.equal(await run('Editor.isDarkMode()'), true); // NEW
        await run('ui.setAndPersistDarkMode(false);void 0'); assert.equal(await run('theme.getNightMode()'), false); await run('ui.setAndPersistDarkMode(true);void 0'); // NEW
        assert.deepEqual(await run('snapshot()'), await run('original')); // NEW

        // NEW: Saved custom backgrounds and image descriptors remain intact in both native canvas layouts.
        for (const page of [true, false]) { // NEW
            await run('g.pageVisible=' + page + ';g.view.validateBackground();void 0'); // NEW
            assert.equal(await run('getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor'), 'rgb(32, 39, 41)'); // NEW
            await run('g.background="#ead9b1";g.view.validateBackground();void 0'); // NEW
            assert.equal(await run('getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor'), 'rgb(234, 217, 177)'); // NEW
            await run('g.background=null;g.view.validateBackground();void 0'); // NEW
        } // NEW
        await run('g.pageVisible=true;g.view.validateBackground();void 0'); // NEW
        const backgroundSrc = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#86b35b"/></svg>'); // NEW
        await run('window.backgroundSrc=' + JSON.stringify(backgroundSrc) + ';g.backgroundImage=new mxImage(backgroundSrc,80,80);g.view.validateBackground();theme.setNightMode(false);theme.setNightMode(true);void 0'); // CHANGE
        assert.equal(await run('g.backgroundImage.src===backgroundSrc&&g.view.backgroundImage!=null'), true); // NEW
        await run('g.backgroundImage=null;g.view.validateBackground();void 0'); // NEW

        // NEW: Text adaptation never becomes editable content; cancelling or committing unchanged HTML is a no-op.
        for (const cancel of [true, false]) { // NEW
            await run('g.startEditingAtCell(html);void 0'); // NEW
            await frames(); // NEW
            assert.equal(await run('getComputedStyle(g.cellEditor.textarea.querySelector("span")).color'), 'rgb(237, 243, 241)'); // NEW
            assert.equal(await run('(()=>{const area=g.cellEditor.textarea,draft=area.innerHTML;area.focus();theme.setNightMode(false);theme.setNightMode(true);return g.cellEditor.textarea===area&&area.innerHTML===draft&&document.activeElement===area;})()'), true); // NEW: appearance changes keep the live editing draft and focus intact.
            await run('g.stopEditing(' + cancel + ');g.setSelectionCell(neutral);void 0'); // NEW
            assert.deepEqual(await run('snapshot()'), await run('original')); // NEW
        } // NEW
        await run('theme.setCanvasColor("midnight","#485153");void 0'); // NEW
        assert.equal(await run('svg()===originalSvg'), true); assert.equal(await run('raster()'), originalPng); // NEW
        const explicit = await run('g.getSvg(null,null,null,null,null,null,null,null,null,null,null,"dark").style.colorScheme'); assert.equal(explicit, 'dark'); // NEW

        // NEW: Native print rendering builds a separate light document, never cloning the adapted on-screen label DOM.
        const print = await run('({html:printDocument(),background:g.background,adaptive:g.adaptiveColors})'); // NEW
        assert.equal(print.html, originalPrint); assert.equal(print.html.includes('#485153'), false); assert.equal(print.background, null); // CHANGE
        fs.writeFileSync(path.join(output, 'print.html'), print.html); // NEW
        console.log('WORKSPACE_PRINT_COMPARISON:passed'); // NEW

        // NEW: The real Settings shell exposes both color pickers and survives theme changes without replacing drafts.
        await require('./canvas-color-popover-production.cjs')({ run, frames, win, screenshot }); // CHANGE
        await screenshot('midnight'); // NEW
        console.log('WORKSPACE_SETTINGS:passed'); // NEW

        // NEW: Permission changes and editor recreation cannot turn a personal choice into an authored change.
        await run('g.setEnabled(false);window.readOnlySnapshot=snapshot();theme.setNightMode(false);theme.setNightMode(true);void 0'); // NEW
        assert.equal(await run('g.isEnabled()'), false); assert.deepEqual(await run('snapshot()'), await run('readOnlySnapshot')); // NEW
        await run('g.setEnabled(true);window.adapter=g.__trellisWorkspaceAppearance;Trellis.ui.installWorkspaceAppearance(ui);void 0'); // NEW
        assert.equal(await run('g.__trellisWorkspaceAppearance===adapter'), true); // NEW

        // NEW: Real file and page switches preserve each document's own background and adaptive-color setting.
        const pages = '<mxfile><diagram id="custom" name="Custom"><mxGraphModel background="#ead9b1"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram><diagram id="default" name="Default"><mxGraphModel adaptiveColors="none"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'; // NEW
        await run('ui.fileLoaded(new LocalFile(ui,' + JSON.stringify(pages) + ',"Pages.drawio"));void 0'); await frames(); // NEW
        assert.equal(await run('getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor'), 'rgb(234, 217, 177)'); // NEW
        await run('ui.selectPage(ui.pages[1]);void 0'); await frames(); // NEW
        assert.equal(await run('getComputedStyle(g.view.backgroundPageShape?.node||g.view.canvas.ownerSVGElement).backgroundColor'), 'rgb(32, 39, 41)'); assert.equal(await run('g.adaptiveColors'), 'none'); // NEW
        const defaultPage = await run('snapshot()'); await run('theme.setNightMode(false);theme.setNightMode(true);void 0'); assert.deepEqual(await run('snapshot()'), defaultPage); // NEW
        console.log('WORKSPACE_FILE_PAGES:passed'); // NEW

        // Task cards use the lane's fill in the full board and explicit colors in the schedule.
        await run(`(()=>{
            theme.setNightMode(false);
            const lane = (title, x, fill) => g.insertVertex(g.getDefaultParent(), null, title, x, 40, 230, 230,
                'swimlane;startSize=40;fillColor=' + fill + ';');
            window.upcoming = lane('UPCOMING (month)', 40, '#BAE6FD');
            window.staged = lane('TODO (staged)', 290, '#E5E7EB');
            const card = (parent, title, badge) => {
                const value = mxUtils.createXmlDocument().createElement('object');
                value.setAttribute('kanban_card', '1');
                value.setAttribute('label', title + '<br/><span><b>' + badge + '</b> 13</span>');
                return g.insertVertex(parent, null, value, 20, 60, 190, 90,
                    'whiteSpace=wrap;html=1;fillColor=swimlane;fontStyle=1;rounded=1;');
            };
            window.task = card(upcoming, 'Check growth', 'Days to Start:');
            window.todo = card(staged, 'Prepare site', 'Days Left:');
            ui.actions.get('fitWindow').funct();
            window.taskColors = cell => {
                const badge = g.view.getState(cell).text.node.querySelector('span');
                return [badge.parentElement, badge, badge.querySelector('b')].map(el => getComputedStyle(el).color);
            };
        })()`);
        await frames();
        const blackText = Array(3).fill('rgb(0, 0, 0)');
        const taskSnapshot = await run('snapshot()');
        for (const dark of [false, true, false]) {
            await run('theme.setNightMode(' + dark + ');void 0'); await frames();
            assert.deepEqual(await run('taskColors(task)'), blackText, 'Upcoming title and countdown');
            assert.deepEqual(await run('taskColors(todo)'), blackText, 'Staged title and countdown');
            assert.equal(await run('paint(task.id)'), 'rgb(186, 230, 253)');
            assert.equal(await run('paint(todo.id)'), 'rgb(229, 231, 235)');
            assert.deepEqual(await run('snapshot()'), taskSnapshot);
            if (dark) await screenshot('midnight-tasks');
        }
        await run('theme.setNightMode(true);g.model.add(staged,task);void 0');
        assert.deepEqual(await run('taskColors(task)'), blackText, 'Moved task');
        for (const fill of ['#DDD6FE', '#C7D2FE', '#BBF7D0', '#E0F2FE', '#F8CECC', '#FFF2CC', '#D5E8D4', '#D1FAE5', '#A7F3D0', '#6EE7B7', '#F3F4F6']) {
            await run('g.setCellStyles("fillColor","' + fill + '",[staged]);void 0');
            assert.deepEqual(await run('taskColors(task)'), blackText, 'Inherited lane color ' + fill);
        }
        for (const fill of ['#F8CECC', '#FFF2CC', '#D5E8D4', '#F3F4F6']) {
            await run('g.setCellStyles("fillColor","' + fill + '",[task]);void 0');
            assert.deepEqual(await run('taskColors(task)'), blackText, 'Scheduled card ' + fill);
        }
        console.log('WORKSPACE_APPEARANCE:passed'); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // NEW
    finally { clearTimeout(watchdog); } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
