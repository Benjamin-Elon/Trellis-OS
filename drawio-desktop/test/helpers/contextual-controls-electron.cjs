/** Use an isolated hidden browser and the production toolbar source; no live projects or accounts. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { app, BrowserWindow } = require('electron'); // CHANGE
const { contextualDashboardSource } = require('./contextual-dashboard-fixture.cjs'); // CHANGE
const project = path.resolve(__dirname, '../..'), output = path.join(project, '.test-artifacts/contextual-controls'); // CHANGE
const profile = path.join(app.getPath('temp'), 'trellis-contextual-controls-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
app.whenReady().then(async () => { // CHANGE
    const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const run = source => win.webContents.executeJavaScript(source), settle = () => run('new Promise(resolve=>setTimeout(resolve,50))'); // CHANGE
    async function capture(name) { await settle(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); } // CHANGE
    /** Verify the rendered text position as well as the layout that centres it. */ // CHANGE
    async function assertYearCentered() { // CHANGE
        const layout = await run(`(() => { const label = toolbar.yearLabel, style = getComputedStyle(label), box = label.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(label); const text = range.getBoundingClientRect(); return { display: style.display, alignItems: style.alignItems, justifyContent: style.justifyContent, height: box.height, horizontalOffset: Math.abs((box.left + box.right - text.left - text.right) / 2) }; })()`); // CHANGE
        assert.equal(layout.display, 'flex'); assert.equal(layout.alignItems, 'center'); assert.equal(layout.justifyContent, 'center'); // CHANGE
        assert.equal(layout.height, 22); assert.ok(layout.horizontalOffset <= 1, 'Year text must be centred within one CSS pixel: ' + JSON.stringify(layout)); // CHANGE
    } // CHANGE
    try { // CHANGE
        fs.mkdirSync(output, { recursive: true }); // CHANGE
        await win.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><style>body{margin:0;background:#f5f0e7;font:13px Arial}#dashboard-host{width:100%;height:calc(100vh - 28px);position:relative}</style><input id="outside" aria-label="Outside toolbar"><div id="dashboard-host"></div>')); // CHANGE
        await run(`window.Draw={loadPlugin(){}}; window.ui={editor:{graph:{destroy(){},removeListener(){},getSelectionCells:()=>[{id:'selected'}]}},removeListener(){},getCurrentFile:()=>({isModified:()=>false})};window.mxEvent={addListener:(node,type,handler)=>node.addEventListener(type,handler),consume(event){event.preventDefault();event.stopPropagation();}};void 0;`); // CHANGE
        await run((fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'))); // CHANGE
        await run(`window.Trellis.users={isEnabled:()=>true,isLoggedIn:()=>true,getEligibleShareScopes:()=>({ok:true}),canInviteScopes:()=>({ok:true})};window.Trellis.sharing={getInfo:()=>({managed:true})};window.contextualBoards=[{id:'one',label:'One'},{id:'two',label:'Two'}];`); // CHANGE
        await run(contextualDashboardSource()); await run(`window.toolbar=exchangeDashboard.mount();exchangeDashboard.render('garden');void 0;`); await capture('garden-desktop'); // CHANGE
        await assertYearCentered(); // CHANGE: initial render must retain the label's flex layout.
        win.webContents.focus(); await run('toolbar.workspaceTasksBtn.focus()'); win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await settle(); // CHANGE
        assert.equal(await run(`toolbar.planBtn.style.display==='none'&&toolbar.workspaceTasksBtn.getAttribute('aria-pressed')==='true'&&!toolbar.shareBtn.disabled`), true); // CHANGE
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
                if (['garden', 'tasks'].includes(mode)) await assertYearCentered(); // CHANGE
                else assert.equal(await run(`getComputedStyle(toolbar.yearLabel).display`), 'none'); // CHANGE
            } // CHANGE
        } // CHANGE
        await capture('garden-restored-narrow'); // CHANGE: retain visual evidence after hidden states.
        console.log('CONTEXTUAL_CONTROLS_RESULT: desktop, narrow, keyboard, and focus passed'); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } finally { win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}).catch(error => { console.error(error); process.exitCode = 1; app.exit(1); }); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
