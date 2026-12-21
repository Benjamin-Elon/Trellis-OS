const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const output = path.resolve(__dirname, '../../.test-artifacts/scheduler-canvas', String(process.pid));
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile')); app.setPath('sessionData', path.join(output, 'profile'));
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu');
const fixturePath = path.join(__dirname, 'scheduler-canvas-fixture.cjs');
const cleanupSource = fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8');
const surfaceCSS = cleanupSource.slice(cleanupSource.indexOf('function ensureSurfaceStyles')).split('style.textContent = `')[1].split('`;')[0];

/** Run the real graph, editor, controller and native popovers together, with an isolated local profile and no visible window. */ // NEW
app.whenReady().then(async () => {
    const phase = value => fs.writeFileSync(path.join(output, 'phase.txt'), value); phase('starting'); // CHANGE
    const deadline = setTimeout(() => { console.error('Native canvas check timed out at ' + fs.readFileSync(path.join(output, 'phase.txt'), 'utf8')); app.exit(1); }, 90000); // CHANGE
    const html = path.join(output, 'canvas.html');
    fs.writeFileSync(html, '<!doctype html><html data-trellis-dialog-theme="parchment"><head><style>html,body{margin:0;width:100%;height:100%;font:12px Arial}#graph{position:absolute;inset:0;overflow:auto}' + surfaceCSS + '</style></head><body><div id="graph"></div></body></html>');
    const win = new BrowserWindow({ show: false, width: 1280, height: 940, webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, offscreen: true, backgroundThrottling: false } });
    win.webContents.setFrameRate(60); win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message); }); // CHANGE
    const run = code => win.webContents.executeJavaScript(code), results = [];
    phase('loading'); await win.loadFile(html); phase('constructing native fixture'); // CHANGE
    await run(`window.alert=message=>{throw new Error('Unexpected native alert: '+message)};window.confirm=message=>{throw new Error('Unexpected native confirmation: '+message)};window.__canvasFixture=require(${JSON.stringify(fixturePath)});void 0;`); phase('constructing fixture'); // CHANGE
    await run(`window.f=__canvasFixture.createSchedulerCanvasFixture(null,{window,phase:value=>require('node:fs').writeFileSync(${JSON.stringify(path.join(output,'phase.txt'))},value)}); f.bed.setAttribute('label','Raised bed (12 in) — Kitchen'); f.graph.container.style.backgroundColor='var(--trellis-surface-base,#faf7f0)';void 0;`); // CHANGE
    await run(cleanupSource.slice(0, cleanupSource.indexOf('Draw.loadPlugin'))); // CHANGE: load shared controls after their production preference dependency.
    if (process.argv.includes('--workspace')) {
        await require('./scheduler-workspace-electron.cjs')(win, run, output);
        clearTimeout(deadline); console.log('SCHEDULER_WORKSPACE_OK ' + output); app.exit(0); return;
    }
    if (process.argv.includes('--input')) {
        await require('./scheduler-canvas-input.cjs')(win.webContents, run, phase);
        clearTimeout(deadline);
        console.log('SCHEDULER_INPUT_OK');
        app.exit(0);
        return;
    }
    if (process.argv.includes('--pending-bed')) { // NEW: exercise an actual unsaved mxGraph bed against the last published garden.
        phase('pending bed'); // NEW
        const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
        await run(`f.graph.removeCells([f.crop, f.basil, f.bed]); f.ui.actions.addAction ||= () => ({}); f.ui.editor.setStatus ||= () => {}; f.ui.menus ||= { get: () => null }; void 0;`); // NEW
        for (const file of ['js/trellis-permission-core.js', 'js/trellis-background-saving.js', 'plugins/garden_planner_plugins/Trellis_Users.js']) { // NEW
            await run(fs.readFileSync(path.join(webapp, file), 'utf8')); // NEW
        } // NEW
        const identity = path.join(__dirname, 'project-identity-fixture.cjs'); // NEW
        const result = await run(`(async () => {
            const users = Trellis.users, identity = require(${JSON.stringify(identity)}), graph = f.graph;
            identity.register(users, window, graph); identity.seedProject(users, 'Admin');
            const page = f.ui.currentPage?.getId?.() || '', key = cell => JSON.stringify([page, String(cell.id)]);
            const garden = { key: key(f.moduleCell), id: f.moduleCell.id, pageId: page, attributes: { garden_module: '1' }, vertex: true };
            graph.__trellisSharedPolicy = { diagramId: users.getDiagramKey({ create: true }), store: users._test.readStore(), cells: new Map([[garden.key, garden]]), teams: {} };
            graph.__trellisReferences.changeAllowed = () => undefined; // NEW: this fixture's catalog has no reference edits.
            const changes = [];
            graph.__trellisSharing = { permissionChanges: () => changes };
            const clock = TrellisBackgroundSaving.create({ pending: () => changes, viewing: () => [], revision: () => 1, publish: async () => {} });
            graph.model.addListener(mxEvent.CHANGE, (_, event) => { const edit = event.getProperty('edit'); if (edit.__trellisUsersRejected) throw new Error(edit.__trellisUsersRejectedReason); changes.push(...edit.changes); clock.changed(); });
            const bed = graph.insertVertex(f.moduleCell, null, f.bed.value.cloneNode(true), 200, 200, 300, 300, f.bed.style);
            await f.openMode(bed);
            const button = f.button('Schedule Planting'), status = clock.getSaveStatus();
            if (!button || button.disabled) throw new Error(button?.title || 'Missing Schedule Planting');
            if (users.canManagePlanting(bed)) throw new Error('The bed was already published');
            button.click();
            await f.waitFor(() => !!f.editor() && !f.owner().getSession().loading);
            clock.dispose();
            return { pending: status.state === 'pending' && status.remainingMs > 0, open: !!f.editor() };
        })()`); // NEW
        assert.deepEqual(result, { pending: true, open: true }); // NEW
        clearTimeout(deadline); console.log('PENDING_BED_SCHEDULER_OK'); app.exit(0); return; // NEW
    } // NEW
    await run(`window.__canvasReady=false; f.openMode().then(()=>{window.__canvasReady=true}).catch(error=>{window.__canvasError=error.stack});void 0;`); // CHANGE
    phase('fitting initial viewport'); // CHANGE
    while (!await run('window.__canvasReady===true')) { const error = await run('window.__canvasError'); if (error) throw new Error(error); await new Promise(resolve => setTimeout(resolve, 30)); } // CHANGE
    async function check(name) {
        phase(name); // CHANGE
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
        await run('f.waitFor(()=>!f.owner().getSession().revealPending&&!f.owner().getSession().revealing)'); // CHANGE: inspect the completed minimal browsing pan.
        // Sample integer layout widths and transformed rectangles together, before capture can advance a frame.
        const value = await run(`(()=>{
            const s=f.owner().getSession(), bedState=f.graph.view.getState(f.bed);
            const rect=n=>{
                const b=n.getBoundingClientRect();
                return {left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:b.width,height:b.height,layoutWidth:n.offsetWidth};
            };
            return {spacing:s.spacing, name:${JSON.stringify(name)},host:rect(s.host),occupancy:rect(s.occupancy),
                column:s.editor?rect(s.editor.column):null,bed:bedState?.shape?.node?rect(bedState.shape.node):null,
                bedVisible:bedState?.shape?.node?getComputedStyle(bedState.shape.node).visibility:null,
                rootOverflow:document.body.scrollWidth>innerWidth+1,
                editorOverflow:!!s.editor&&s.editor.bridge.tabsBody.scrollWidth>s.editor.bridge.tabsBody.clientWidth+2,
                notice:s.notice.textContent};
        })()`);
        fs.writeFileSync(path.join(output, name + '.html'), await run('document.documentElement.outerHTML')); // CHANGE: retain the actual native DOM when a layout assertion fails.
        results.push(value); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
        assert.equal(await run('getComputedStyle(f.owner().getSession().host).backgroundColor'), 'rgba(0, 0, 0, 0)', name + ' workspace must leave the native graph visible'); // CHANGE
        assert.equal(value.rootOverflow, false, name + ' outer overflow');
        if (!value.spacing) assert.ok(await run(`(()=>{const s=f.owner().getSession(),bottom=s.occupancy.getBoundingClientRect().bottom,bed=f.graph.view.getState(f.bed),header=bed.text?.boundingBox,pan=f.graph.panDy||0,origin=f.graph.container.getBoundingClientRect().top+f.graph.container.clientTop,top=Math.min(bed.shape.node.getBoundingClientRect().top,header?.height?origin+header.y-f.graph.container.scrollTop+pan:Infinity);return bottom<=top-15.5&&[...f.graph.__trellisPlantingGroup.overlay.registry.values()].every(entry=>{const r=entry.panel?.getBoundingClientRect();return !r?.height||bottom<=r.top-15.5})})()`), name + ' occupancy clears the painted bed header and planting panel'); // CHANGE
        if (!value.spacing) assert.ok(value.bed && value.bed.width > 0 && value.bed.left >= -1 && value.bed.right <= value.host.right + 1 && value.bed.top >= -1 && value.bed.bottom <= value.host.bottom + 1, name + ' native bed must fit: ' + JSON.stringify(value)); // CHANGE
        assert.ok(value.occupancy.top >= -1 && value.occupancy.bottom <= value.host.bottom + 1, JSON.stringify(value));
        if (value.column) assert.ok(value.occupancy.left >= -1 && value.occupancy.right <= value.host.right + 1, JSON.stringify(value));
        else assert.ok(Math.abs(value.occupancy.left + value.occupancy.width / 2 - value.bed.left - value.bed.width / 2) < 2, JSON.stringify(value));
        if (value.column) assert.ok(value.column.left >= -1 && value.column.right <= value.host.right + 1 && value.column.top >= -1 && value.column.bottom <= value.host.bottom + 1, JSON.stringify(value));
        if (value.column) assert.ok(value.column.right <= value.occupancy.left || value.column.left >= value.occupancy.right || value.column.top >= value.occupancy.bottom || value.column.bottom <= value.occupancy.top, name + ' panels overlap: ' + JSON.stringify(value)); // CHANGE
        assert.equal(value.editorOverflow, false, name + ' editor overflow');
        if (value.column) { // CHANGE: both docking sides, stacking and zoom use the same available rectangle.
            const toolbarBottom = await run("document.querySelector('.trellis-garden-dashboard-toolbar-panel').getBoundingClientRect().bottom"); // CHANGE
            assert.ok(value.occupancy.top >= toolbarBottom && value.column.top >= toolbarBottom, name + ' toolbar clearance'); // CHANGE
            if (value.host.width >= 824) { // CHANGE
                assert.ok(Math.abs(value.column.top - value.occupancy.top) <= 1, name + ' top alignment'); // CHANGE
                // Check exact layout width independently of Chromium's transformed DOMRect float.
                const expected = Math.min(520, Math.max(380, value.host.layoutWidth - 744));
                assert.equal(value.column.layoutWidth, expected);
                assert.ok(Math.abs(value.column.width - expected) < 0.001, name + ' rendered editor width: ' + value.column.width);
            } else assert.ok(value.column.top >= value.occupancy.bottom, name + ' stacked panels'); // CHANGE
            assert.ok(Math.abs(value.occupancy.width - (value.host.width - 48 - (value.host.width >= 824 ? value.column.width + 16 : 0))) <= 1, name + ' full preview width');
            if (value.spacing) assert.equal(await run(`(()=>{const s=f.owner().getSession(),p=s.workspace.preview,b=s.subject.bounds,v=f.graph.view,c=f.graph.container,x=(b.x+v.translate.x)*v.scale-c.scrollLeft,y=(b.y+v.translate.y)*v.scale-c.scrollTop;return x>=p.x-2&&x+b.width*v.scale<=p.x+p.width+2&&y>=p.y-2&&y+b.height*v.scale<=p.y+p.height+2})()`),true,name+' spacing footprint fits'); // CHANGE
            assert.ok(await run(`['.usl-scheduler-header','.usl-scheduler-footer'].every(selector=>{const r=f.editor().querySelector(selector).getBoundingClientRect();return r.height>0&&r.top>=0&&r.bottom<=innerHeight})`), name + ' header/footer visible'); // CHANGE
        } // CHANGE
        assert.equal(await run(`(()=>{const s=f.owner().getSession();return s.rows.scrollWidth<=s.rows.clientWidth+2&&s.occupancy.scrollWidth<=s.occupancy.clientWidth+2})()`),true,name+' plot must not scroll horizontally away from its axis'); // CHANGE
        assert.equal(await run(`(()=>{const s=f.owner().getSession(),axis=s.axisTicks.getBoundingClientRect(),tracks=[...s.rows.querySelectorAll('.trellis-scheduling-track')],today=s.today?.getBoundingClientRect(),label=s.today?.firstChild.getBoundingClientRect(),card=s.occupancy.getBoundingClientRect();return tracks.every(n=>{const r=n.getBoundingClientRect();return Math.abs(r.left-axis.left)<1&&Math.abs(r.width-axis.width)<1})&&document.querySelectorAll('[data-occupancy-today]').length===(s.today?1:0)&&!document.querySelector('[data-usl-today-marker]')&&(!today||Math.abs(today.left-axis.left-axis.width*s.todayPercent/100)<2&&label.left>=card.left&&label.right<=card.right&&label.top>=card.top)})()`),true,name+' all tracks share the axis and single unclipped Today marker'); // CHANGE
        assert.equal(await run(`(()=>{const markers=[...document.querySelectorAll('[data-usl-lifecycle-marker]')].map(n=>n.getBoundingClientRect()).sort((a,b)=>a.left-b.left);return markers.every((r,i)=>!i||r.left>=markers[i-1].right-.5)})()`),true,name+' milestone controls remain separate after layout changes'); // CHANGE
    }
    await check('occupancy');
    await run(fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-overlay-viewport.js'), 'utf8'));
    await run('TrellisOverlayViewport.install(f.graph);void 0');
    const centers = await run(`(async () => {
        const {container, view} = f.graph, state = f.owner().getSession();
        const original = view.translate.x, samples = [];
        for (const offset of [-2, 2, 0]) {
            view.setTranslate(original + offset * container.clientWidth / view.scale, view.translate.y);
            await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
            const bed = view.getState(f.bed).shape.node.getBoundingClientRect();
            const panel = state.occupancy.getBoundingClientRect();
            samples.push({offset, delta: panel.left + panel.width / 2 - bed.left - bed.width / 2,
                outside: panel.right < 0 || panel.left > innerWidth,
                overflow: document.body.scrollWidth > innerWidth + 1});
        }
        return samples;
    })()`);
    for (const sample of centers) assert.ok(!sample.overflow && sample.outside === !!sample.offset && Math.abs(sample.delta) < 2, JSON.stringify(sample));
    if (process.argv.includes('--row-actions')) {
        const contents = win.webContents;
        const settle = () => run('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
        const move = async selector => {
            const point = await run(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                const rect = el.getBoundingClientRect();
                const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
                const hit = document.elementFromPoint(x, y);
                if (!el.contains(hit)) throw Error('Unreachable ' + el.className + ' at ' + [x, y] + ', hit ' + hit?.className);
                return {x, y};
            })()`);
            contents.sendInputEvent({ type: 'mouseMove', ...point });
            await settle();
            return point;
        };
        const click = point => {
            for (const type of ['mouseDown', 'mouseUp']) contents.sendInputEvent({ type, button: 'left', clickCount: 1, ...point });
        };
        const expectActions = async (...ids) => {
            const visible = await run(`[...document.querySelectorAll('[data-scheduling-action]')]
                .filter(button => getComputedStyle(button).visibility === 'visible')
                .map(button => button.closest('[data-planting-id]').dataset.plantingId)`);
            assert.deepEqual(visible.sort(), ids.flatMap(id => Array(4).fill(id)).sort());
        };
        const header = '.trellis-scheduling-occupancy-head strong';
        const basil = '[data-planting-id="basil"] .trellis-scheduling-label';
        const radish = '[data-planting-id="radish"]';
        phase('bed-only hover');
        await move(header); await expectActions();
        await move(basil); await expectActions('basil');
        await move(header); await expectActions();
        click(await move(basil + ' button'));
        await run('f.waitFor(() => f.graph.getSelectionCell() === f.basil && !f.owner().getSession().revealPending && !f.owner().getSession().revealing)');
        const before = await run('f.snapshot()');
        phase('selected and hovered rows');
        await move(header); await expectActions('basil');
        await move(radish + ' .trellis-scheduling-label'); await expectActions('radish');
        await move(basil); await expectActions('basil');
        await move(radish + ' .trellis-scheduling-track'); await expectActions('radish');
        await move(header); await expectActions('basil');

        phase('keyboard focus with a stationary pointer over another row');
        await move(basil);
        contents.debugger.attach('1.3');
        await contents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
        await run(`document.querySelector('${radish}').focus()`);
        const actions = ['before', 'edit', 'companion', 'after'];
        const actionSelector = action => '[data-scheduling-action="' + action + '"]';
        for (const target of ['.trellis-scheduling-label button', '.trellis-scheduling-bar', ...actions.map(actionSelector)]) {
            contents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
            contents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
            await settle();
            assert.ok(await run(`document.activeElement.matches('${radish} ${target}')`),
                'Tab to ' + target + ', focused ' + await run('document.activeElement.outerHTML.slice(0, 180)'));
            await expectActions('radish');
        }
        await run('document.activeElement.blur()'); await expectActions('basil');

        phase('hovered action opens the correct source');
        await move(radish + ' .trellis-scheduling-label');
        let point;
        for (const action of actions) {
            point = await move(radish + ' ' + actionSelector(action));
            await expectActions('radish');
        }
        assert.equal(await run(`f.graph.getSelectionCell() === f.basil && f.owner().getSession().selectedId === 'basil' &&
            document.querySelector('[data-planting-id].selected').dataset.plantingId === 'basil'`), true);
        assert.equal(await run('f.snapshot()'), before);
        click(point);
        await run('f.waitFor(() => f.editor() && !f.owner().getSession().loading && f.owner().getSession().fitted)');
        assert.equal(await run('f.owner().getSession().source === f.crop'), true);
        phase('docked scheduler and cancel');
        await run('f.owner().getSession().rows.scrollTop = 0');
        await settle();
        await move(basil); await expectActions('radish', 'basil');
        await run(`f.button('Cancel', f.editor()).click(); f.waitFor(() => !f.editor() && !f.owner().getSession().returning)`);
        await move(header); await expectActions('basil');

        phase('backward turnover uses the candidate harvest duration');
        await run("f.crop.setAttribute('harvest_window_days', '30'); void 0");
        await move(radish + ' .trellis-scheduling-label');
        click(await move(radish + ' ' + actionSelector('before')));
        await run('f.waitFor(() => f.editor() && !f.owner().getSession().loading && f.owner().getSession().fitted)');
        assert.equal(await run('f.owner().getSession().preview.endISO'), '2026-10-17');
        assert.match(await run('f.editor().querySelector(".usl-crop-combobox select").selectedOptions[0].textContent'), /No gap.*2026-10-17/);
        await run(`f.button('Cancel', f.editor()).click(); f.waitFor(() => !f.editor() && !f.owner().getSession().returning)`);
        await run("f.crop.value.removeAttribute('harvest_window_days'); void 0");

        phase('narrow and touch layouts');
        win.setContentSize(470, 940); // Stay inside the narrow breakpoint at fractional Windows scaling.
        await run("document.documentElement.dataset.trellisDialogTheme = 'midnight'; f.waitFor(() => innerWidth <= 480)");
        await settle();
        await move(radish + ' .trellis-scheduling-label'); await expectActions('radish');
        await contents.debugger.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true });
        await settle();
        assert.equal(await run("matchMedia('(pointer:coarse)').matches"), true);
        await expectActions('basil', 'radish');
        contents.debugger.detach();
        await run('f.owner().dispose();void 0');
        clearTimeout(deadline); console.log('SCHEDULER_ROW_ACTIONS_OK'); app.exit(0); return;
    }
    if (process.argv.includes('--occupancy-clearance')) { // CHANGE: isolate the layout regression from unrelated scheduler form checks.
        async function checkClearance(name, clipped = false) { // CHANGE
            phase(name); await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
            await run('f.waitFor(()=>!f.owner().getSession().revealPending&&!f.owner().getSession().revealing)'); // CHANGE
            const value = await run(`(()=>{const s=f.owner().getSession(),box=s.occupancy.getBoundingClientRect(),container=f.graph.container,origin=container.getBoundingClientRect().top+container.clientTop,bed=f.graph.view.getState(f.bed),label=bed.text?.boundingBox,pan=f.graph.panDy||0,panel=f.graph.__trellisPlantingGroup.overlay.registry.get(f.crop.id)?.panel,r=panel?.getBoundingClientRect(),panelTop=r?.height&&getComputedStyle(panel).visibility!=='hidden'?r.top:Infinity,bedTop=Math.min(bed.shape.node.getBoundingClientRect().top,label?.height?origin+label.y-container.scrollTop+pan:Infinity);return {top:box.top,bottom:box.bottom,height:box.height,bedTop,panelTop:Number.isFinite(panelTop)?panelTop:null,gap:Math.min(bedTop,panelTop)-box.bottom,view:{...f.root.TrellisSchedulerCanvas.captureViewport(f.graph)}}})()`); // CHANGE
            assert.ok(value.gap >= 15.5 && value.gap <= 17, name + ': ' + JSON.stringify(value)); // CHANGE
            assert.ok(clipped ? value.top < 0 : value.top >= 23.5, name + ' viewport policy: ' + JSON.stringify(value)); // CHANGE
            fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG()); return value; // CHANGE
        } // CHANGE
        await run(`f.graph.setCellStyles('verticalLabelPosition','top',[f.bed]);f.graph.setCellStyles('verticalAlign','bottom',[f.bed]);f.graph.setCellStyles('spacingBottom',40,[f.bed]);f.graph.view.scaleAndTranslate(1,0,200);f.graph.container.scrollTop=0;f.graph.setSelectionCell(f.crop);f.owner().show(f.crop);void 0;`); // CHANGE
        const header = await checkClearance('clearance-header'); // CHANGE
        assert.ok(header.panelTop > header.bedTop, 'the external bed header supplies the higher boundary'); // CHANGE
        await run(`window.__clearanceXML=f.snapshot();window.__clearancePanel=f.graph.__trellisPlantingGroup.overlay.registry.get(f.crop.id).panel;__clearancePanel.style.top=(parseFloat(__clearancePanel.style.top)-140)+'px';void 0;`); // CHANGE
        const panel = await checkClearance('clearance-panel'); assert.ok(panel.panelTop < panel.bedTop, 'the raised planting panel supplies the higher boundary'); // CHANGE
        await run(`__clearancePanel.style.height=(__clearancePanel.offsetHeight+40)+'px';void 0;`); await checkClearance('clearance-resized-panel'); // CHANGE
        await run(`__clearancePanel.style.visibility='hidden';void 0;`); await checkClearance('clearance-hidden-panel'); // CHANGE
        await run(`__clearancePanel.style.visibility='';f.graph.__trellisPlantingGroup.overlay.refreshView();f.graph.view.scaleAndTranslate(1,0,-100);f.graph.setSelectionCell(f.bed);f.owner().show(f.bed);window.__panEntry={...f.root.TrellisSchedulerCanvas.captureViewport(f.graph)};window.__panDelta=24-parseFloat(f.owner().getSession().occupancy.style.top);void 0;`); // CHANGE
        const revealed = await checkClearance('clearance-revealed'); // CHANGE
        assert.ok(await run(`(()=>{const v=f.root.TrellisSchedulerCanvas.captureViewport(f.graph);return v.scale===__panEntry.scale&&v.x===__panEntry.x&&v.left===__panEntry.left&&Math.abs(v.y-__panEntry.y-__panDelta/v.scale)<1})()`), 'selection pans only by the required vertical distance'); // CHANGE
        await run(`f.graph.container.dispatchEvent(new WheelEvent('wheel',{bubbles:true}));f.graph.view.scaleAndTranslate(1,0,-100);void 0;`); // CHANGE
        const manual = await checkClearance('clearance-manual-pan', true); assert.equal(manual.view.y, -100, 'manual pan is not corrected'); // CHANGE
        await run(`window.dispatchEvent(new Event('resize'));void 0;`); await checkClearance('clearance-window-resize'); // CHANGE
        await run(`window.__clearanceCrops=Array.from({length:7},(_,i)=>f.planting('clearance-'+i,{sow_date:'2026-01-01',harvest_end:'2026-01-08'}));window.__clearanceXML=f.snapshot();void 0;`); // CHANGE
        await checkClearance('clearance-content-growth'); // CHANGE
        await run(`f.graph.view.scaleAndTranslate(1.61,25,250);f.graph.container.scrollLeft=11;f.graph.container.scrollTop=19;void 0;`); await checkClearance('clearance-zoom-scroll'); // CHANGE
        await win.setSize(760, 940); await checkClearance('clearance-narrow'); // CHANGE
        assert.equal(await run('f.snapshot()===__clearanceXML'), true, 'layout and camera changes preserve authored XML'); // CHANGE
        await run(`f.graph.clearSelection();window.dispatchEvent(new Event('resize'));void 0;`); // CHANGE
        assert.equal(await run('f.owner().getSession()'), null, 'selection retirement releases the observed surface'); // CHANGE
        await run('f.owner().dispose();void 0;'); clearTimeout(deadline); console.log('SCHEDULER_CANVAS_CLEARANCE_OK ' + output); app.exit(0); return; // CHANGE
    } // CHANGE
    await run(`const dashboard=document.createElement('div');dashboard.className='trellis-garden-dashboard-toolbar-panel';dashboard.style.cssText='position:fixed;top:8px;left:12px;right:12px;height:40px';document.body.append(dashboard);void 0;`); // CHANGE: simulate the garden toolbar before entering edit mode.
    await run(`document.querySelector('[data-planting-id="radish"]').focus({preventScroll:true});void 0;`); await check('row-actions'); // CHANGE
    assert.equal(await run(`(()=>{const row=document.querySelector('[data-planting-id="radish"]'),controls=[...row.querySelectorAll('[data-scheduling-action]')],rects=controls.map(n=>n.getBoundingClientRect()),bar=row.querySelector('.trellis-scheduling-bar').getBoundingClientRect();return controls.every(n=>getComputedStyle(n).visibility==='visible')&&rects.every((r,i)=>!i||r.left>=rects[i-1].right+3)&&rects.every(r=>Math.abs((r.top+r.bottom)/2-(bar.top+bar.bottom)/2)<2)})()`),true,'four short-bar controls share the crop lane without overlapping'); // CHANGE
    await run(`document.querySelector('[data-planting-id="radish"] [data-scheduling-action="edit"]').click(); f.waitFor(()=>!!f.editor()&&!f.owner().getSession().loading&&!!f.owner().getSession().fitted);`);
    await check('schedule');
    assert.ok(await run(`(()=>{const s=f.owner().getSession(),body=s.editor.bridge.tabsBody;
        return body.scrollHeight<=body.clientHeight+1 && !body.querySelector('.usl-scheduler-summary,.usl-scheduler-context,[data-scheduler-bed-context]') &&
            !!s.occupancy.querySelector('[aria-label="Season start year"]') && !!body.querySelector('details:not([open])');
    })()`), 'default Schedule fits without scrolling with a single year in Occupancy');
    assert.equal(results.at(-1).column.width, 520); // CHANGE
    assert.equal(results.at(-1).column.top, 56); // CHANGE
    await run(`dashboard.style.height='72px';f.waitFor(()=>f.owner().getSession().workspace.occupancy.y===88)`); // CHANGE: wrapping can happen without a window resize.
    await new Promise(resolve => setTimeout(resolve, 650)); await check('wrapped-toolbar'); // CHANGE
    assert.equal(results.at(-1).column.top, 88); // CHANGE
    assert.ok(await run(`(()=>{const body=f.owner().getSession().editor.bridge.tabsBody;return body.scrollHeight<=body.clientHeight+1})()`), 'Schedule still fits below a wrapped toolbar');
    await run(`window.__historyBeforeTextUndo=f.undoManager.history.length;const year=f.editor().querySelector('[aria-label="Season start year"]');year.focus();year.select();void 0;`); await win.webContents.insertText('2028'); await run(`f.waitFor(()=>f.owner().getSession().preview.seasonYear===2028)`); // CHANGE
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['control']}); win.webContents.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['control']}); await run(`f.waitFor(()=>f.editor().querySelector('[aria-label="Season start year"]').value==='2026'&&f.owner().getSession().preview.seasonYear===2026)`); assert.equal(await run('f.undoManager.history.length===__historyBeforeTextUndo'),true,'native text undo must not invoke graph history'); // CHANGE
    assert.deepEqual(await run(`(()=>{const s=f.owner().getSession(),row=document.querySelector('[data-planting-id="radish"]'),axis=document.querySelector('.trellis-scheduling-ticks').getBoundingClientRect(),track=row.querySelector('[data-usl-lifecycle-marker]').parentElement.getBoundingClientRect(),today=s.today.getBoundingClientRect(),label=s.today.firstChild.getBoundingClientRect(),card=s.occupancy.getBoundingClientRect();return {toolbar:!!document.querySelector('.trellis-scheduling-toolbar'),outsideStatus:!!s.host.querySelector(':scope>.trellis-scheduling-notice'),ownBar:!!row.querySelector('.trellis-scheduling-bar'),season:!!s.occupancy.querySelector('[data-scheduler-selected-season]'),today:document.querySelectorAll('[data-occupancy-today]').length,innerToday:document.querySelectorAll('[data-usl-today-marker]').length,aligned:Math.abs(axis.left-track.left)<1&&Math.abs(axis.width-track.width)<1,labelFits:label.left>=card.left&&label.right<=card.right&&label.top>=card.top,todayAligned:Math.abs(today.left-axis.left-axis.width*s.todayPercent/100)<2}})()`), { toolbar:false,outsideStatus:false,ownBar:false,season:false,today:1,innerToday:0,aligned:true,labelFits:true,todayAligned:true }); // CHANGE: the embedded track uses the exact same plot and only one Today marker.

    await run(`document.querySelector('[data-usl-lifecycle-stage="SOW"]').click();f.waitFor(()=>!!document.querySelector('[data-scheduler-timing-popover]'));`); // CHANGE
    const checkPopover = async (name, selector, placement) => {
        await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
        const result = await run(`(()=>{
            const s=f.owner().getSession(), el=f.editor().querySelector('${selector}');
            const p=el.getBoundingClientRect(), card=s.occupancy.getBoundingClientRect();
            const gap=p.bottom<=card.top?'above':p.top>=card.bottom+7?'below':p.right<=card.left-7?'left':p.left>=card.right+7?'right':'overlap';
            return { gap, inside:p.left>=0&&p.top>=0&&p.right<=innerWidth&&p.bottom<=innerHeight,
                width:Math.round(card.width), normal:Math.round(s.workspace.preview.width),
                fits:el.scrollWidth<=el.clientWidth+1, active:!!s.occupancy.querySelector('[data-timeline-active]') };
        })()`);
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
        assert.equal(result.gap, placement, name);
        assert.equal(result.normal-result.width, placement==='below'?0:308, name);
        assert.ok(result.inside && result.fits, name);
        assert.equal(result.active, selector==='[data-scheduler-timing-popover]', name);
    };
    await checkPopover('desktop-sow','[data-scheduler-timing-popover]','below');
    const checkPopoverYear = async () => {
        assert.ok(await run(`(()=>{
            const popup=document.querySelector('[data-scheduler-timing-popover=SOW]');
            const year=popup.querySelector('[data-date-part=year]');
            const spins=popup.querySelector('.usl-timing-spins');
            const season=f.owner().getSession().occupancy.querySelector('[aria-label="Season start year"]');
            return year.textContent===season.value && year.tabIndex===-1 && year.getBoundingClientRect().width>0 &&
                spins?.getBoundingClientRect().width>0 && !year.contains(spins) &&
                popup.querySelectorAll('input[data-date-part]').length===2 &&
                popup.querySelector('input[type=date]').value.startsWith(season.value+'-');
        })()`), 'the visible year follows Occupancy and is skipped by keyboard navigation');
    };
    await checkPopoverYear();
    await run(`f.button('Cancel',document.querySelector('[data-scheduler-timing-popover]'))?.click();void 0;`); // CHANGE
    await run(`f.plants[0].quality_temp_max_c=0;
        f.owner().getSession().editor.bridge.changeYear(2027).then(()=>f.waitFor(()=>document.querySelector('[data-scheduler-timing-popover=SOW]')!=null));`);
    await checkPopoverYear();
    assert.ok(await run(`(()=>{
        const popup=document.querySelector('[data-scheduler-timing-popover=SOW]');
        popup.querySelector('[aria-label="Close timing editor"]').click();
        const marker=document.querySelector('[data-usl-lifecycle-stage=SOW]');
        const triangle=getComputedStyle(marker,'::after');
        return marker.dataset.dateSeverity==='warning' && triangle.clipPath.startsWith('polygon') &&
            triangle.backgroundColor==='rgb(250, 204, 21)' && document.activeElement===marker &&
            !popup.isConnected && marker.getAttribute('aria-label').includes('Heat may reduce crop quality');
    })()`), 'dismissing an advisory returns focus to the marked date');
    await run(`delete f.plants[0].quality_temp_max_c;f.owner().getSession().editor.bridge.changeYear(2026);`);
    await run(`f.owner().getSession().fitted=null;f.button('Move scheduler to the other side',f.editor()).click();f.waitFor(()=>!!f.owner().getSession().fitted);`); await check('right-side'); // CHANGE
    await run(`f.owner().getSession().fitted=null;f.button('Move scheduler to the other side',f.editor()).click();f.waitFor(()=>!!f.owner().getSession().fitted);`); // CHANGE
    await run(`f.button('Tasks',f.editor()).click();f.waitFor(()=>f.owner().getSession().editor.bridge.tabsBody.firstChild===f.owner().getSession().editor.bridge.tasks);`); await check('tasks');
    await run(`f.button('Add Task',f.editor()).click();f.waitFor(()=>!!f.editor().querySelector('.usl-task-offset'))`); // CHANGE
    async function checkTaskFields(name) { // CHANGE
        const sizes = await run(`(()=>{const editor=f.editor().querySelector('.usl-task-editor'); // CHANGE: duration anchors and repeat cutoffs are mutually exclusive.
            function choose(value){const select=[...editor.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value===value));select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));}
            const [start,end,cutoff]=editor.querySelectorAll('.usl-task-offset'), widths=group=>[...group.children].map(el=>el.offsetWidth);
            choose('anchor_range');const anchored=[widths(start),widths(end)];
            choose('fixed_days');editor.querySelector('input[type=checkbox]').click();choose('until_anchor');
            f.owner().getSession().editor.bridge.tabsBody.scrollTop=10000;
            return [...anchored,widths(cutoff)];
        })()`); // CHANGE
        await check(name); // CHANGE
        assert.ok(await run(`(()=>{const axis=f.editor().querySelector('[data-usl-task-timeline-axis]');if(!axis)return false;
            const labels=[...axis.parentElement.querySelectorAll('[data-usl-task-timeline-month-label],[data-usl-task-timeline-year-label],[data-usl-task-timeline-today-label],span')].filter(n=>getComputedStyle(n).visibility==='visible').map(n=>n.getBoundingClientRect());
            return labels.length>=2 && labels.every((a,i)=>labels.slice(i+1).every(b=>a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom));
        })()`),name+' calendar captions and endpoints remain separate'); // CHANGE
        assert.equal(sizes.length, 3); // CHANGE
        for (const [days,direction,stage] of sizes) assert.ok(days >= 60 && direction >= 80 && stage >= 130, name + JSON.stringify(sizes)); // CHANGE
    } // CHANGE
    await checkTaskFields('task-offsets'); // CHANGE
    await win.setSize(980, 940); await new Promise(resolve => setTimeout(resolve, 750)); await checkTaskFields('task-offsets-narrow'); // CHANGE
    await run(`f.button('Cancel', f.editor().querySelector('.usl-task-editor')).click();void 0;`); // CHANGE
    await win.setSize(1280, 940); await new Promise(resolve => setTimeout(resolve, 750)); // CHANGE
    await run(`f.button('Spacing',f.editor()).click();f.waitFor(()=>!!f.editor().querySelector('.manual-link-spacing-editor'));`); await check('spacing');
    await win.setSize(760, 940); await run('f.waitFor(()=>!!f.owner().getSession().fitted)'); await new Promise(resolve => setTimeout(resolve, 750)); await check('narrow');
    await run(`document.documentElement.dataset.trellisDialogTheme='midnight';`); await check('midnight');
    await run(`window.sowMarker=()=>document.querySelector('[data-usl-lifecycle-stage=SOW]');
        sowMarker().dispatchEvent(new MouseEvent('mouseenter'));void 0`);
    await checkPopover('hover-sow','.usl-lifecycle-marker-tooltip','below');
    await run(`sowMarker().click();window.openTiming=document.querySelector('[data-scheduler-timing-popover]');
        f.waitFor(()=>!!openTiming&&!document.querySelector('.usl-lifecycle-marker-tooltip'))`);
    await checkPopover('side-sow','[data-scheduler-timing-popover]','left');
    await run(`window.monthInput=openTiming.querySelector('[data-date-part=month]');
        monthInput.value='04';monthInput.dispatchEvent(new Event('input',{bubbles:true}));
        f.waitFor(()=>parseFloat(sowMarker()?.dataset.timelinePercent)<40)`);
    await checkPopover('side-preview','[data-scheduler-timing-popover]','left');
    await win.setSize(480, 940); await new Promise(resolve => setTimeout(resolve, 750)); await check('small-midnight'); // CHANGE
    await checkPopover('small-sow','[data-scheduler-timing-popover]','below');
    await checkPopoverYear();
    assert.ok(await run(`openTiming.isConnected && monthInput.value==='04' && document.activeElement===openTiming.querySelector('[data-date-part=day]')`));
    assert.ok(await run(`!!document.activeElement.parentElement.querySelector('[aria-label="Increase day"]')`));
    await run(`f.button('Cancel',openTiming).click();void 0`);
    win.webContents.setZoomFactor(.85); await new Promise(resolve => setTimeout(resolve, 750)); await check('small-zoom85'); // CHANGE
    await run('f.owner().getSession().fitted=null;void 0');
    await win.setSize(1280, 940); win.webContents.setZoomFactor(1.2);
    await run(`f.waitFor(()=>{
        const s=f.owner().getSession(), container=f.graph.container;
        return Math.abs(innerWidth - ${win.getContentSize()[0]} / 1.2) <= 1 &&
            !!s.fitted && !s.stacked && s.host.clientWidth===container.clientWidth &&
            Math.abs(s.host.getBoundingClientRect().top-container.getBoundingClientRect().top-container.clientTop)<1;
    })`);
    await check('desktop-zoom120');
    await run(`f.button('Cancel',f.editor()).click();window.__calendarDate=Date;void 0;`); await new Promise(resolve=>setTimeout(resolve,600)); // CHANGE
    for (const [name,date] of [['today-start','2026-01-01'],['today-end','2027-03-01']]) { await run(`window.Date=class extends __calendarDate{constructor(...args){super(...(args.length?args:[${JSON.stringify(date+'T12:00:00')}]))}};f.owner().show(f.bed,{year:2026});void 0;`); await check(name); } // CHANGE: both axis boundaries retain one complete Today label.
    await run(`window.Date=__calendarDate;window.__scrollCrops=Array.from({length:7},(_,i)=>f.planting('scroll-'+i,{sow_date:'2026-01-01',harvest_end:'2026-01-08'}));f.owner().show(f.bed,{year:2026});const rows=f.owner().getSession().rows;rows.scrollTop=rows.scrollHeight;rows.dispatchEvent(new Event('scroll'));void 0;`); assert.equal(await run(`f.owner().getSession().rows.scrollHeight>f.owner().getSession().rows.clientHeight`),true,'the occupancy rows exercise real vertical scrolling'); await check('scrolled-rows'); // CHANGE
    await run(`f.graph.removeCells([f.crop,f.basil,...__scrollCrops]);f.graph.setSelectionCell(f.bed);f.owner().show(f.bed);void 0;`); await check('empty-bed'); // CHANGE
    await run(`f.button('Schedule Planting').click();f.waitFor(()=>!!f.editor()&&!f.owner().getSession().loading&&!!f.owner().getSession().fitted);`);await check('empty-draft'); // CHANGE
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
    await run(`f.owner().dispose();void 0`); clearTimeout(deadline); console.log('SCHEDULER_CANVAS_ELECTRON_OK ' + output); app.exit(0); // CHANGE: stop the isolated native runtime as one owner rather than tearing down a renderer with queued Node callbacks.
}).catch(error => { console.error(error.stack); app.exit(1); });
