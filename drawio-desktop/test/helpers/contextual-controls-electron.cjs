/** Use an isolated hidden browser and the production toolbar source; no live projects or accounts. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { app, BrowserWindow } = require('electron'); // CHANGE
const { pathToFileURL } = require('node:url');
const { contextualDashboardSource } = require('./contextual-dashboard-fixture.cjs'); // CHANGE
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), output = path.join(project, '.test-artifacts/contextual-controls'); // CHANGE
const profile = path.join(app.getPath('temp'), 'trellis-contextual-controls-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Renderer: ' + event.message); });
    const run = source => win.webContents.executeJavaScript(source), settle = () => run('new Promise(resolve=>setTimeout(resolve,50))'); // CHANGE
    async function capture(name) { await settle(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); } // CHANGE
    async function press(keyCode) {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
        if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
        await settle();
    }
    /** Verify the rendered text position as well as the layout that centres it. */ // CHANGE
    async function assertYearCentered() { // CHANGE
        const layout = await run(`(() => { const label = toolbar.yearLabel, style = getComputedStyle(label), box = label.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(label); const text = range.getBoundingClientRect(); return { display: style.display, alignItems: style.alignItems, justifyContent: style.justifyContent, height: box.height, horizontalOffset: Math.abs((box.left + box.right - text.left - text.right) / 2) }; })()`); // CHANGE
        assert.equal(layout.display, 'flex'); assert.equal(layout.alignItems, 'center'); assert.equal(layout.justifyContent, 'center'); // CHANGE
        assert.equal(layout.height, 22); assert.ok(layout.horizontalOffset <= 1, 'Year text must be centred within one CSS pixel: ' + JSON.stringify(layout)); // CHANGE
    } // CHANGE
    try { // CHANGE
        fs.mkdirSync(output, { recursive: true }); // CHANGE
        await win.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><base href="' + pathToFileURL(webapp + path.sep).href + '"><style>body{margin:0;background:#f5f0e7;font:13px Arial}#dashboard-host{width:100%;height:calc(100vh - 28px);position:relative}</style><input id="outside" aria-label="Outside toolbar"><div id="dashboard-host"></div>')); // CHANGE
        await run(`window.Draw={loadPlugin(){}}; window.ui={editor:{graph:{destroy(){},removeListener(){},getSelectionCells:()=>[{id:'selected'}]}},removeListener(){},getCurrentFile:()=>({isModified:()=>false})};window.mxEvent={addListener:(node,type,handler)=>node.addEventListener(type,handler),consume(event){event.preventDefault();event.stopPropagation();}};void 0;`); // CHANGE
        await run(require('./fixture-source.cjs').pluginRuntime());
        for (const script of ['js/trellis-personal-preferences.js', 'plugins/garden_planner_plugins/Trellis_UI_Cleanup.js', 'plugins/garden_planner_plugins/Trellis_Inventories.js']) {
            await run(fs.readFileSync(path.join(webapp, script), 'utf8'));
        }
        await run(`window.contextualBoards=[{id:'one',label:'One'},{id:'two',label:'Two'}];
            window.Trellis.sharing = { getSyncSummary: () => ({ tone: 'green', statusText: 'Syncing normally' }) };
            window.catalogues = [];
            ui.editor.graph.__trellisIrrigationPlanner = { openCatalogManager(garden) { catalogues.push(garden.id); } }; void 0;`);
        await run(contextualDashboardSource()); await run(`window.toolbar=exchangeDashboard.mount();exchangeDashboard.render('garden');void 0;`); await capture('garden-desktop'); // CHANGE
        await assertYearCentered(); // CHANGE: initial render must retain the label's flex layout.
        assert.deepEqual(await run(`[...toolbar.leftControls.children].filter(node => node.getClientRects().length).slice(-4).map(node => node.textContent)`), ['Plan', 'Allocate', 'Inventories ▾', 'The Grand Exchange']);
        assert.equal(await run('toolbar.rightActions.innerText'), 'Sync');
        assert.equal(await run('toolbar.syncBtn.getBoundingClientRect().top === toolbar.planBtn.getBoundingClientRect().top'), true);
        win.webContents.focus();
        await run('toolbar.equipmentBtn.focus()');
        await press('Enter');
        assert.equal(await run('document.activeElement.textContent'), 'Equipment');
        await press('Tab');
        await press('Tab');
        assert.equal(await run('document.activeElement.textContent'), 'Irrigation');
        await capture('garden-inventories');
        await press('Enter');
        assert.deepEqual(await run('catalogues'), ['garden']);
        assert.equal(await run('document.activeElement === toolbar.equipmentBtn'), true);
        await run('toolbar.workspaceTasksBtn.focus()');
        await press('Enter');
        assert.equal(await run(`toolbar.planBtn.style.display==='none'&&toolbar.workspaceTasksBtn.getAttribute('aria-pressed')==='true'&&toolbar.syncBtn.getClientRects().length>0&&!toolbar.syncBtn.disabled`), true);
        win.setSize(480, 800); await settle(); await capture('tasks-narrow'); // CHANGE
        await assertYearCentered(); // CHANGE: verify text geometry when the toolbar wraps.
        assert.equal(await run(`toolbar.panel.getBoundingClientRect().right<=innerWidth&&toolbar.panel.scrollWidth<=toolbar.panel.clientWidth+1`), true); // CHANGE
        assert.equal(await run(`Math.abs(toolbar.prev.getBoundingClientRect().top-toolbar.next.getBoundingClientRect().top)<1`), true); // CHANGE: wrapping must not split the year navigation pair.
        await run(`exchangeDashboard.render('garden');toolbar.planBtn.focus();exchangeDashboard.render('team');void 0;`); assert.equal(await run(`document.activeElement!==toolbar.planBtn&&getComputedStyle(document.activeElement).display!=='none'`), true); // CHANGE
        await run(`document.getElementById('outside').focus();exchangeDashboard.render('roadmap');void 0;`); assert.equal(await run(`document.activeElement.id==='outside'`), true); // CHANGE
        await run(`exchangeDashboard.render('garden');toolbar.planBtn.focus();exchangeDashboard.render('blank');void 0;`); assert.equal(await run(`document.activeElement===toolbar.createGardenBtn&&toolbar.prev.style.display==='none'`), true); await capture('blank-narrow'); // CHANGE
        for (const width of [1280, 480]) { // CHANGE: repeated renders and hide/show transitions must restore centring at both widths.
            win.setSize(width, 800); await settle(); // CHANGE
            for (const mode of ['garden', 'garden', 'tasks', 'team', 'tasks', 'roadmap', 'garden', 'blank', 'tasks', 'garden']) { // CHANGE
                await run(`exchangeDashboard.render('${mode}');void 0;`); // CHANGE
                assert.equal(await run('toolbar.panel.getBoundingClientRect().right <= innerWidth && toolbar.panel.scrollWidth <= toolbar.panel.clientWidth + 1'), true, mode + ' at ' + width);
                if (mode === 'garden') {
                    assert.equal(await run('toolbar.syncBtn.getBoundingClientRect().top === toolbar.leftControls.lastElementChild.getBoundingClientRect().top'), true, 'Sync shares the last row at ' + width);
                }
                if (['garden', 'tasks'].includes(mode)) await assertYearCentered(); // CHANGE
                else assert.equal(await run(`getComputedStyle(toolbar.yearLabel).display`), 'none'); // CHANGE
            } // CHANGE
        } // CHANGE
        await capture('garden-restored-narrow'); // CHANGE: retain visual evidence after hidden states.
        console.log('CONTEXTUAL_CONTROLS_RESULT: desktop, narrow, keyboard, and focus passed'); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } finally { win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}).catch(error => { console.error(error); process.exitCode = 1; app.exit(1); }); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
