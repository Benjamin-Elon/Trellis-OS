const enterDiagramView = require('./diagram-view.cjs');
const { fullImage } = require('./project-images.cjs'); // NEW: supply a required cover in the isolated creation fixture.
if (process.env.TRELLIS_PHASE5_HIDDEN === '1') require('./phase5-hidden-windows.cjs'); // NEW: install after Electron initialization, before importing the production entry.
require('../../src/main/trellis-asset-scheme.cjs'); // NEW: production protocol privileges must precede app readiness.
/** Native-input regression against the real desktop entrypoint and plugin loader. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { GRACEFUL_SHUTDOWN_MS } = require('./electron-shutdown.cjs'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const childProcess = require('node:child_process'); // NEW
const { syncBuiltinESMExports } = require('node:module'); // NEW
const { app, dialog, ipcMain, session } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'); // NEW
const output = path.resolve(process.env.TRELLIS_NATIVE_FOCUS_OUTPUT || path.join(project, '.test-artifacts/garden-settings-focus', String(process.pid))); // CHANGE
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-settings-focus-')); // NEW
const stopFile = process.env.TRELLIS_FIXTURE_STOP_FILE; // NEW
if (stopFile && (path.basename(stopFile) !== 'stop' || path.dirname(path.dirname(path.resolve(stopFile))) !== path.resolve(os.tmpdir()) || !path.basename(path.dirname(stopFile)).startsWith('trellis-fixture-run-'))) throw Error('Invalid settings fixture stop path.'); // NEW
const parentControl = stopFile ? setInterval(() => { if (fs.existsSync(stopFile)) void finish(1); }, 100) : null; // NEW
app.once('quit', () => clearInterval(parentControl)); // NEW
const foreground = process.env.TRELLIS_SETTINGS_FOCUS_FOREGROUND === '1'; // NEW: normal test runs follow the existing hidden Electron fixture convention.
if(foreground&&process.env.TRELLIS_PHASE5_HIDDEN==='1')throw new Error('Native focus cannot use the hidden/emulated fixture.'); // NEW
if(foreground&&process.env.TRELLIS_SETTINGS_DISCARD==='1')throw new Error('Native focus must execute the complete creation/keyboard scenario.'); // CHANGE: the saved-content regression is separate from foreground focus qualification.
const nativeFocus={kind:'phase5-native-focus',platform:process.platform,mode:'foreground',focusEmulation:false,complete:false,cases:[]}; // NEW
if(foreground)require('./phase5-owned-daemons.cjs')({app,directory:path.join(output,'owned-daemons')}); // NEW
let fixtureLoginItem={openAtLogin:false};app.setLoginItemSettings=value=>{fixtureLoginItem={...value};};app.getLoginItemSettings=()=>({...fixtureLoginItem}); // NEW: isolated project creation must not alter Windows startup registration.
const children = new Set(), originalSpawn = childProcess.spawn; // NEW
childProcess.spawn = (...args) => { const child = originalSpawn(...args); children.add(child); child.once('close', () => children.delete(child)); return child; }; syncBuiltinESMExports(); // NEW
for (const name of ['appData', 'documents', 'userData', 'sessionData']) { const dir = path.join(profile, name); fs.mkdirSync(dir); app.setPath(name, dir); } // NEW
app.disableHardwareAcceleration(); // CHANGE: use Chromium's normal isolated GPU process; in-process GPU can stall renderer creation on Windows.
if (!foreground && process.env.TRELLIS_SETTINGS_DISCARD !== '1') { // CHANGE: match existing native fixtures' scheduling while this production window is deliberately hidden.
    app.commandLine.appendSwitch('disable-background-timer-throttling'); app.commandLine.appendSwitch('disable-renderer-backgrounding'); // CHANGE
    app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling'); // CHANGE
} // CHANGE
if (process.env.TRELLIS_SETTINGS_DISCARD === '1') { app.commandLine.appendSwitch('in-process-gpu'); app.commandLine.appendSwitch('no-sandbox'); app.commandLine.appendSwitch('disable-gpu'); } // CHANGE: match the existing production fixtures on restricted Windows hosts.
let win, stage = 'startup', heldQuery = null, holdCities = false, closing = false; // NEW
const runDeadline = Date.now() + 125000; // CHANGE: every operation shares the existing test-wide budget, including real identity/daemon startup.
const databaseEvents = [], collaborationEvents = [], preparationEvents = []; // CHANGE: retain safe target-level diagnostics from this test's real IPC boundary.
app.on('browser-window-created', (_event, created) => { win = created; created.hide(); created.webContents.setBackgroundThrottling(false); created.webContents.on('console-message', event => { if (event.message?.startsWith('Focus regression renderer:')) console.error(event.message); }); }); // NEW
const delay = ms => new Promise(resolve => setTimeout(resolve, ms)); // NEW
/** Bound each renderer operation independently and identify the operation that stalled. */ // CHANGE
async function run(source, label = stage) { // CHANGE
    stage = label; let timer; if (!win || win.isDestroyed()) throw new Error('Editor window is not loaded: ' + label); // CHANGE
    try { return await Promise.race([win.webContents.executeJavaScript('try {\n' + source + '\n} catch (error) { console.error("Focus regression renderer:", error.stack); throw error; }'), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Renderer operation timed out: ' + label)), Math.max(1, runDeadline - Date.now())); })]); } // CHANGE: do not introduce a shorter startup deadline than the original 125-second watchdog.
    finally { clearTimeout(timer); } // CHANGE
} // CHANGE
const watchdog = setTimeout(() => { console.error('Focus regression stalled at ' + stage); void finish(1); }, 125000); // NEW

/** Readiness polling must never repair focus or replace missing native input. */ // NEW
async function until(source, label) { // NEW
    stage = label; const deadline = Date.now() + (process.env.TRELLIS_SETTINGS_DISCARD === '1' ? 40000 : 15000); // CHANGE: recovery fixtures include full production reopening and reference preparation.
    while (Date.now() < deadline) { if (await run(source).catch(() => false)) return; await delay(20); } // NEW
    throw new Error('Timed out waiting for ' + label); // NEW
} // NEW

/** Hit-test and click the real control; a successful DOM focus call is insufficient. */ // NEW
async function click(selector) { // CHANGE
    const panel = await run(`document.querySelector(${JSON.stringify(selector)})?.closest('[role=tabpanel][hidden]')?.id || null`); // NEW
    if (panel) await click('[role=tab][aria-controls="' + panel + '"]'); // NEW: navigate with a real tab click before clicking its field.
    if (!foreground && await run('!document.hasFocus()')) { win.webContents.focus(); await until('document.hasFocus()', 'pointer surface activation'); } // CHANGE: a real pointer gesture activates its web contents; never assign focus to the target field.
    await run(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'nearest'});focusFrames()`); // NEW: City Manager's footer is inside a scrolling form.
    // Report the real obstruction to the test driver. Throwing inside the editor would
    // open an error dialog over the control and destroy the diagnostic screenshot.
    const point = await run(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node) return { error: 'Missing test control' };
        const rect = node.getBoundingClientRect();
        const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
        const hit = document.elementFromPoint(x, y);
        if (!node.contains(hit)) return { error: 'Control is covered', x, y, tag: node.tagName,
            blocker: hit?.tagName, className: hit?.getAttribute('class'), guide: !!hit?.closest('.trellis-quickstart-card') };
        return { x, y };
    })()`, 'click ' + selector);
    if (point.error) throw new Error(selector + ' ' + JSON.stringify(point));
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 }); // NEW
    await run('focusFrames()'); // NEW
} // NEW
async function key(keyCode, modifiers = []) { // NEW
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); // CHANGE
    if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r', modifiers }); // CHANGE: Chromium activates focused buttons on the native Enter character event.
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); // CHANGE
    await run('focusFrames()'); // NEW
} // NEW
async function type(text) { // NEW
    for (const keyCode of text) win.webContents.sendInputEvent({ type: 'char', keyCode }); // NEW
    await run('focusFrames()'); // NEW
} // NEW
async function replaceText(selector, text) { // NEW
    await click(selector); await key('A', ['control']); await type(text); // NEW
} // NEW
async function markButton(label, marker, topOnly = true) { // NEW
    await run(`(() => { const root=${topOnly ? 'focusUi.dialog.container' : 'document'};const node=[...root.querySelectorAll('button')].find(node=>node.textContent===${JSON.stringify(label)});if(!node)throw new Error('Missing '+${JSON.stringify(label)});node.setAttribute('data-focus-action',${JSON.stringify(marker)}); })()`); // NEW
    return '[data-focus-action="' + marker + '"]'; // NEW
} // NEW

/** Prepare a populated, saved diagram; the reported failure is adding a subsequent garden. */ // NEW
async function initialize() { // NEW
    await app.whenReady(); // NEW
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true })); // NEW
    await import(pathToFileURL(path.join(project, 'src/main/electron.js'))); // NEW
    const [preparationHandler]=ipcMain.listeners('rendererReq');assert.ok(preparationHandler);ipcMain.removeListener('rendererReq',preparationHandler);ipcMain.on('rendererReq',(event,args)=>{const tracked=args.action==='trellisReferences'||args.action==='trellisShare'&&args.method==='collaborationAction',item=tracked?{stage,action:args.action,method:args.method,kind:args.payload?.kind,at:Date.now()}:null;if(item)preparationEvents.push(item);const result=preparationHandler(event,args);if(item)Promise.resolve(result).then(()=>preparationEvents.push({...item,completedAt:Date.now()}),error=>preparationEvents.push({...item,error:error.message}));return result;}); // NEW: observe production preparation without replacing its replies, persistence or authority.
    await until('!!window.Draw?.loadPlugin && !!window.TrellisGardenHome', 'production loader'); // NEW
    await run('Draw.loadPlugin(ui=>{window.focusUi=ui;});void 0;', 'editor plugin registration'); // CHANGE: startup file loading waits for authentication.
    // The splash also owns an identity gate while the initial session is being read.
    await until('!!document.querySelector(".trellis-identity-gate:not([inert]) [data-onboarding-screen=login]")', 'login screen');
    await run(`trellisGardenLibrary.cities().then(catalog => trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:'Focus Test',password:'focus-test-password',license:{version:'3',termsVersion: '3', declaration: 'ordinary',oathCompletedAt:new Date().toISOString(),name:'Focus Test',signature:'Focus Test',email:'focus@example.test'}})).then(result=>trellisIdentity.saveProfile({...result.session,profile:{displayName:'Focus Test'}})).then(()=>true)`, 'create licensed identity and required profile'); // CHANGE: complete fixture setup through the authenticated bridge before opening projects.
    // Re-enter login to read the persisted session unless startup already accepted it.
    await require('./identity-onboarding.cjs').resumeIdentity(run, until, 'focusUi');
    if (!foreground && process.env.TRELLIS_PHASE5_HIDDEN !== '1') { win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); } // CHANGE: hidden regression runs need a focusable Chromium surface; foreground qualification remains unmodified. // CHANGE: the normal login read observes the newly created session.
    await until('TrellisIdentityGate.isReady(focusUi) && !focusUi.openingFile', 'licensed startup ready'); // CHANGE
    await run(`(async()=>{const session=await trellisIdentity.getSession();await trellisIdentity.saveProfile({identityId:session.identityId,generation:session.generation,profile:{displayName:'Focus Test'}});})()`, 'explicit fixture public name'); // CHANGE: project labels use reviewed profile names, never an implicit private username.
    const starterPath = await run(`trellisGardenLibrary.create({fullImage:${JSON.stringify(fullImage)},name:'Focus test'}).then(garden=>{window.focusGarden=garden;return garden.path;})`, 'create library garden'); // CHANGE
    const blankProject = fs.readFileSync(starterPath, 'utf8'); // CHANGE
    await run(`window.starterState='opening';window.starterOpening=TrellisGardenHome.openPath(focusUi,focusGarden.path,{starterPending:true}).then(result=>{starterState='completed '+result;return result},error=>{starterState=error.stack;throw error});void 0;`, 'open library garden'); // CHANGE
    await until('!!focusUi.editor.graph.__trellisModules && !!focusUi.editor.graph.__trellisTaskManager && !!focusUi.editor.graph.__trellisRoadmapManager && !!focusUi.getCurrentFile()', 'companion plugins'); // NEW
    await run(`window.graph=focusUi.editor.graph;window.focusRejected=[];window.focusErrors=[];addEventListener('unhandledrejection',event=>{if(focusErrors.length<8)focusErrors.push(String(event.reason?.message||event.reason));});graph.model.addListener(mxEvent.CHANGE,(_sender,event)=>{const edit=event.getProperty('edit');if(edit?.__trellisUsersRejected&&focusRejected.length<8)focusRejected.push({reason:edit.__trellisUsersRejectedReason,changes:edit.changes.slice(0,8).map(change=>({type:change.constructor?.name,id:change.cell?.id||change.child?.id,attribute:change.attribute}))});});window.focusFrames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));window.gardenSearch=()=>focusUi.dialog?.container.querySelector('[data-trellis-quickstart="settings-city"] .trellis-city-popup input');window.clusterCounts=()=>['garden_module','team_module','task_module','roadmap_module'].map(attr=>Object.values(graph.model.cells).filter(cell=>cell.getAttribute?.(attr)==='1').length);void 0;`); // CHANGE
    await until('clusterCounts().every(count => count === 1)', 'initial garden cluster'); // NEW
    assert.deepEqual(await run('clusterCounts()'), [1, 1, 1, 1]); // CHANGE
    const starterRole = await run(`(() => { // NEW
        const cells = Object.values(graph.model.cells), roles = cells.filter(cell => /(?:^|;)role_card=1(?:;|$)/.test(cell.style || '')); // NEW
        const [role] = roles, board = cells.find(cell => cell.getAttribute?.('board_role') === 'main'); // NEW
        const roster = graph.__trellisTaskManager.getBoardRoleRoster(board); // NEW
        return { count: roles.length, id: role?.id, userId: role?.getAttribute('trellis_role_user_id'), adminId: Trellis.users.getCurrentUser().id, // NEW
            team: role?.parent.getAttribute('label'), roster: roster.map(({ id, name, roleTitle }) => ({ id, name, roleTitle })) }; // NEW
    })()`); // NEW
    assert.equal(starterRole.count, 1); // NEW
    assert.equal(starterRole.userId, starterRole.adminId); // NEW
    assert.equal(starterRole.team, 'New Team'); // NEW
    assert.deepEqual(starterRole.roster, [{ id: starterRole.id, name: 'Focus Test', roleTitle: 'Project Owner' }]);
    await until('!!gardenSearch()', 'required initial garden settings'); // CHANGE
    await until(`focusUi.dialog.container.querySelector('[aria-label="Project address"]') === document.activeElement`, 'initial project address focus');
    if (process.env.TRELLIS_SETTINGS_DISCARD === '1') { await exerciseInitialDiscard(starterPath, blankProject, starterRole.adminId); return; } // CHANGE
    assert.equal(await run(`focusUi.hideDialog(true,true);!!gardenSearch()&&![...focusUi.dialog.container.querySelectorAll('button')].some(button=>button.textContent==='Cancel')`), true); // CHANGE
    assert.match(await run(`new Promise(resolve=>focusUi.getCurrentFile().save(false,()=>resolve('saved'),error=>resolve(error.message)))`), /Finish Garden Settings/); // CHANGE
    await run(`focusUi.dialog.container.querySelector('.trellis-location-modes button:first-child').click();gardenSearch().value='Buenos';gardenSearch().dispatchEvent(new Event('input'));void 0;`, 'search initial city'); // CHANGE
    await until('!!gardenSearch().closest(".trellis-city-popup").querySelector(".trellis-city-tree button")', 'initial city result'); // CHANGE
    await run(`gardenSearch().closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();focusUi.dialog.container.querySelector('[data-setup-next]').click();focusUi.dialog.container.querySelector('[data-trellis-quickstart=settings-units]').value='';focusUi.dialog.container.querySelector('[data-setup-next]').click();void 0;`, 'submit invalid settings'); // CHANGE: choose the required city before testing missing units.
    await until('focusUi.dialog?.container.textContent.includes("Choose display units.")', 'required units validation'); // CHANGE
    await delay(await run('TrellisBackgroundSaving.QUIET_PERIOD_MS + 300')); // CHANGE: exceed the normal content autosave delay with settings still open.
    assert.equal(fs.readFileSync(starterPath, 'utf8'), blankProject); // CHANGE
    await run(`const units=[...focusUi.dialog.container.querySelectorAll('select')].find(node=>node.querySelector('option[value=metric]'));units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));focusUi.dialog.container.querySelector('[data-setup-next]').click();focusUi.dialog.container.querySelector('[data-trellis-quickstart=settings-save]').click();void 0;`, 'accept initial garden settings'); // CHANGE
    // Initial persistence can take longer than a UI transition. Wait for the real save under the fixture deadline.
    assert.equal(await run('starterOpening', 'save initial garden settings'), true);
    await until('!focusUi.getCurrentFile().__trellisStarterSetup && focusUi.dialogs.length===0', 'configured starter saved');
    await run('window.firstGarden=Object.values(graph.model.cells).find(cell=>cell.getAttribute?.("garden_module")==="1");void 0;'); // CHANGE
    const { inspectDiagram } = await import(pathToFileURL(path.join(project, 'src/main/trellis-share-protocol.js'))); // CHANGE
    const accepted = inspectDiagram(fs.readFileSync(starterPath, 'utf8')).cells.map(cell => cell.node); // CHANGE
    assert.deepEqual(['garden_module', 'team_module', 'task_module', 'roadmap_module'].map(attr => accepted.filter(cell => cell.getAttribute(attr) === '1').length), [1, 1, 1, 1]); // CHANGE
    assert.equal(accepted.find(cell => cell.getAttribute('garden_module') === '1').hasAttribute('unit_system'), false);
    assert.equal(await run('TrellisPreferences.units(focusUi)'), 'metric');
    await run(`(${enterDiagramView})(graph)`);
    assert.deepEqual(accepted.filter(cell => cell.getAttribute('trellis_role_user_id') === starterRole.adminId).map(cell => cell.getAttribute('id')), [starterRole.id]); // NEW
    await run('focusFrames()'); // NEW
    assert.deepEqual(await run('clusterCounts()'), [1, 1, 1, 1]); // NEW
    if (process.env.TRELLIS_SETTINGS_FOCUS_TRACE === '1') await run(fs.readFileSync(path.join(__dirname, 'garden-settings-focus-trace.js'), 'utf8')); // NEW: normal regressions must not depend on instrumented focus functions.
    // Hold only this sample window's Cities SELECT, preserving the production preload and SQL handler. // NEW
    const [handler] = ipcMain.listeners('rendererReq'); assert.ok(handler); // NEW
    const { diffObjects } = await import(pathToFileURL(path.join(project, 'src/main/trellis-collaboration-protocol.js'))); // CHANGE
    ipcMain.removeListener('rendererReq', handler); // NEW
    ipcMain.on('rendererReq', (event, args) => { // NEW
        if (args.action === 'trellisShare' && args.method === 'collaborationAction') { const input = args.payload; let targets = input.targets; try { if (process.env.TRELLIS_SETTINGS_FOCUS_TRACE === '1' && input.xml && input.baseXml) targets = diffObjects(input.baseXml, input.xml).targets; } catch (error) { targets = [error.message]; } collaborationEvents.push({stage,kind:input.kind,targets}); } // CHANGE: expensive document-diff diagnostics are opt-in so they cannot change normal native timing.
        if ((args.action === 'dbQuery' || args.action === 'trellisReferences' && args.method === 'query') && /SELECT\s+\*\s+FROM\s+Cities\s+ORDER/i.test(args.sql || args.payload?.sql || '')) { // CHANGE: new gardens query their captured reference database through the production bridge.
            databaseEvents.push({ kind: 'cities-query', held: holdCities }); // NEW
            if (holdCities) { holdCities = false; heldQuery = () => { databaseEvents.push({ kind: 'cities-release' }); return handler(event, args); }; return; } // NEW
        } // NEW
        return handler(event, args); // NEW
    }); // NEW
    // Activate the test surface once before creation; never repair focus after opening a field. // NEW
    if (foreground) { win.show(); win.focus(); win.webContents.focus(); } else win.webContents.focus(); // CHANGE: acquire the native surface once, before the tested dialogs; never refocus them to repair a failure.
    await until('document.hasFocus()', 'initial surface activation'); // NEW
} // NEW

/** Real garden opening ignores obsolete native drafts and restarts setup from saved state. */ // CHANGE
async function exerciseInitialDiscard(starterPath, blankProject, adminId) { // CHANGE
    stage = 'garden draft suppression'; // CHANGE
    assert.equal(await run('focusUi.getCurrentFile().__trellisDisableDrafts'), true); // CHANGE
    assert.equal(await run('typeof trellisShare.recoveryAction'), 'undefined'); // CHANGE
    await run(`window.originalGardenId=focusUi.dialog.container.querySelector('[data-quickstart-garden]').dataset.quickstartGarden;const name=focusUi.dialog.container.querySelector('[data-trellis-quickstart="settings-name"]');name.value='Discard this entry';name.dispatchEvent(new Event('input',{bubbles:true}));void 0;`); // CHANGE
    await run('focusUi.getCurrentFile().saveDraft();void 0;'); await delay(11000); // CHANGE
    assert.equal(fs.readFileSync(starterPath, 'utf8'), blankProject); // CHANGE
    const obsolete = path.join(path.dirname(starterPath), '.$' + path.basename(starterPath) + '.dtmp'); // CHANGE
    fs.writeFileSync(obsolete, await run('focusUi.getFileData()')); const oldDraft = fs.readFileSync(obsolete, 'utf8'); // CHANGE
    await run('Promise.resolve(focusUi.fileLoaded(null,true)).then(()=>{while(focusUi.dialogs?.length)focusUi.hideDialog();return true;})'); // CHANGE
    await run(`window.starterState='reopening';window.starterOpening=TrellisGardenHome.openPath(focusUi,${JSON.stringify(starterPath)},{starterPending:true}).then(result=>{starterState='completed '+result;return result;},error=>{starterState=error.stack;throw error;});void 0;`); // CHANGE
    await until('!!gardenSearch()', 'fresh starter settings'); // CHANGE
    assert.equal(await run(`focusUi.dialog.container.querySelector('[data-trellis-quickstart="settings-name"]').value==='Discard this entry'`), false); // CHANGE
    assert.equal(await run(`!!document.querySelector('[aria-label="Continue unfinished work"],[aria-label="Private recovery drafts"]')`), false); // CHANGE
    assert.deepEqual(await run('clusterCounts()'), [1, 1, 1, 1]); assert.equal(fs.readFileSync(obsolete, 'utf8'), oldDraft); // CHANGE
    await run(`focusUi.dialog.container.querySelector('.trellis-location-modes button:first-child').click();gardenSearch().value='Buenos';gardenSearch().dispatchEvent(new Event('input'));gardenSearch().closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();const units=focusUi.dialog.container.querySelector('[data-trellis-quickstart="settings-units"]');units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));focusUi.dialog.container.querySelector('[data-setup-next]').click();focusUi.dialog.container.querySelector('[data-setup-next]').click();focusUi.dialog.container.querySelector('[data-trellis-quickstart="settings-save"]').click();void 0;`); // CHANGE
    await until('!focusUi.getCurrentFile().__trellisStarterSetup && focusUi.dialogs.length===0', 'fresh setup save'); // CHANGE
    assert.equal(await run('starterOpening'), true); assert.equal(fs.readFileSync(obsolete, 'utf8'), oldDraft); // CHANGE
    const { inspectDiagram } = await import(pathToFileURL(path.join(project, 'src/main/trellis-share-protocol.js'))); // NEW
    const accepted = inspectDiagram(fs.readFileSync(starterPath, 'utf8')); // NEW
    assert.equal(accepted.cells.filter(({ node }) => node.getAttribute('trellis_role_user_id') === adminId).length, 1); // NEW
} // CHANGE
/** Exercise the actual garden creation overlay, with existing clusters left intact. */ // CHANGE
async function createGarden(pass, delayed) { // NEW
    stage = 'create garden ' + pass; holdCities = delayed; // NEW
    if (!foreground) win.webContents.focus(); await until('document.hasFocus()', 'creation surface activation'); // CHANGE: establish native gesture ownership before creation, never repair focus after a settings field opens.
    await run(`while(focusUi.dialogs?.length)focusUi.hideDialog();graph.view.setScale(1);const bounds=graph.getGraphBounds();const right=(bounds.x+bounds.width)/graph.view.scale-graph.view.translate.x;graph.view.setTranslate(-(right+1000),0);graph.container.scrollLeft=0;graph.container.scrollTop=0;graph.view.validate();void 0;`); // CHANGE: choose actual empty canvas beyond current content instead of assuming every module is narrower than 5,000 pixels.
    await until('graph.isEnabled() && Trellis.users.isLoggedIn() && Trellis.sharing.getInfo()?.editingAvailability?.available !== false && Trellis.sharing.getStatus()?.editingAvailability?.available !== false', 'verified authoring before creation'); // CHANGE: wait for the accepted city/profile projection before sending the first native creation gesture.
    await run('focusFrames()'); // NEW
    const point = await run('(()=>{const rect=graph.container.getBoundingClientRect();for(const y of [250,350,450])for(const x of [180,380,580]){const hit=document.elementFromPoint(rect.left+x,rect.top+y);if(hit&&graph.container.contains(hit)&&!graph.getCellAt(x+graph.container.scrollLeft,y+graph.container.scrollTop))return{x:Math.round(rect.left+x),y:Math.round(rect.top+y)};}throw Error("No unobstructed empty canvas point");})()'); // CHANGE: the dashboard must not intercept the fixture gesture.
    if(process.env.TRELLIS_SETTINGS_GESTURE_TRACE==='1')await run(`window.nativeCreationTrace=[];window.nativeCreationPass=${pass};if(!window.nativeCreationTraceInstalled){window.nativeCreationTraceInstalled=true;const record=value=>{if(nativeCreationTrace.length<40)nativeCreationTrace.push({at:performance.now(),pass:nativeCreationPass,...value});};graph.addMouseListener({mouseDown(_sender,me){const event=me.getEvent();record({kind:'down',cell:me.getCell()?.id,x:me.graphX,y:me.graphY,ctrl:event.ctrlKey,shift:event.shiftKey,meta:event.metaKey,detail:event.detail,target:event.target?.tagName});},mouseMove(){},mouseUp(_sender,me){record({kind:'up',cell:me.getCell()?.id,x:me.graphX,y:me.graphY});}});graph.model.addListener(mxEvent.CHANGE,(_sender,event)=>record({kind:'model',changes:event.getProperty('edit')?.changes?.slice(0,4).map(change=>({type:change.constructor.name,id:(change.cell||change.child)?.id,attribute:change.attribute}))}));new MutationObserver(records=>{for(const item of records)if(item.target.classList?.contains('trellis-root-module-overlay'))record({kind:'overlay',display:item.target.style.display,visibility:item.target.style.visibility});}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['style']});}void 0;`); // CHANGE: optional bounded diagnostics observe the first native gesture without repairing or retrying it.
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 }); // NEW
    await until('!!document.querySelector(".trellis-root-module-overlay") && getComputedStyle(document.querySelector(".trellis-root-module-overlay")).display!=="none"', 'creation controls'); // NEW
    await click(await markButton('Create a new garden', 'create-' + pass, false)); // CHANGE
    await until('!!document.querySelector(".trellis-setup [data-setup-panel=garden] input[type=text]")', 'garden details');
    await run(`window.settingsBody=document.querySelector('.trellis-setup');window.nameField=settingsBody.querySelector('input[type=text]');nameField.setAttribute('data-focus-name','1');void 0;`);
    assert.deepEqual(await run('clusterCounts()'), Array(4).fill(pass));
    await until('!!settingsBody.querySelector(".trellis-garden-source:enabled")', 'available templates');
    console.log('INITIAL_FOCUS:', JSON.stringify(await run('({name:document.activeElement===nameField,tag:document.activeElement.tagName,type:document.activeElement.type,documentFocus:document.hasFocus(),insideDialog:focusUi.dialog.container.contains(document.activeElement),editing:graph.isEditing(),mouseDown:graph.isMouseDown})'))); // NEW
    assert.equal(await run('document.activeElement===nameField'), true, 'new settings receive initial focus'); // NEW
    assert.equal(await run('document.hasFocus()'), true); if (foreground) assert.equal(win.isFocused(), true); // CHANGE
    if (process.env.TRELLIS_PHASE5_HIDDEN === '1') { assert.equal(win.isVisible(), false); assert.equal(win.webContents.isOffscreen(), true); console.log('HIDDEN_FOCUS_SCOPE: actual Chromium focus and following native keyboard editing; OS foreground focus remains outside hidden qualification'); } // NEW
    else assert.equal(win.webContents.isFocused(), true); // CHANGE: retain native focus qualification for ordinary visible runs; offscreen windows have no OS focus target.
    if(foreground){const initial=await observeNativeFocus();assert.equal(await run('document.activeElement===nameField'),true);nativeFocus.cases.push({delayedCities:delayed,initial:{...initial,gardenNameFocused:true},keyboardPassed:false});} // NEW
} // NEW

/** Observe actual native/renderer focus without changing it or invoking Chromium emulation. */ // NEW
async function observeNativeFocus(){ // NEW
    const value={visible:win.isVisible(),offscreen:win.webContents.isOffscreen(),windowFocused:win.isFocused(),webContentsFocused:win.webContents.isFocused(),documentFocused:await run('document.hasFocus()')}; // NEW
    assert.equal(value.visible,true);assert.equal(value.offscreen,false);assert.equal(value.windowFocused,true);assert.equal(value.webContentsFocused,true);assert.equal(value.documentFocused,true);return value; // NEW
} // NEW

/** Browser-default editing, filtering and Escape must work after all creation callbacks. */ // NEW
async function verifyInputs(pass) { // NEW
    await replaceText('[data-focus-name]', 'Second garden'); // NEW
    assert.equal(await run('nameField.value'), 'Second garden'); // NEW
    await key('Left', ['shift']); assert.equal(await run('nameField.selectionEnd-nameField.selectionStart'), 1); await key('Backspace'); // NEW
    assert.equal(await run('nameField.value'), 'Second garde'); // NEW
    await key('A', ['control']); assert.equal(await run('nameField.selectionEnd-nameField.selectionStart'), 12); // NEW
    await type('Garden ' + pass); // NEW
    await key('Tab'); assert.equal(await run('document.activeElement.matches(".trellis-garden-source")'), true);
    await key('Enter');
    await until('!!settingsBody.querySelector(".trellis-garden-sources:popover-open")', 'open template picker');
    await key('Down'); await key('Escape');
    assert.equal(await run('document.activeElement.matches(".trellis-garden-source") && document.activeElement.textContent'), 'Trellis defaults');
    await key('Tab', ['shift']); assert.equal(await run('document.activeElement===nameField'), true); // NEW
    await click('.trellis-setup [data-setup-next]');
    assert.deepEqual(await run('clusterCounts()'), Array(4).fill(pass));
    await click('.trellis-setup [data-setup-back]');
    assert.equal(await run('nameField.value'), 'Garden ' + pass);
    await click('.trellis-setup [data-setup-next]');
    await click(await markButton('Create Garden', 'finish'));
    await until('focusUi.dialogs.length===0', 'garden created');
    assert.deepEqual(await run('clusterCounts()'), Array(4).fill(pass + 1));
    await run('window.createdGarden=graph.getSelectionCell();void 0;');
    assert.equal(await run('createdGarden.getAttribute("garden_name")'), 'Garden ' + pass);
    await until('[...document.querySelectorAll("button")].some(node=>node.textContent==="Edit Garden Settings" && node.offsetWidth>0)', 'configured garden settings action');
    await click(await markButton('Edit Garden Settings', 'edit', false));
    if (holdCities || heldQuery) { // NEW
        const deadline = Date.now() + 10000; while (!heldQuery && Date.now() < deadline) await delay(20); // NEW
        assert.ok(heldQuery, 'the real city request must reach the held database boundary'); // NEW
        assert.equal(await run('!!gardenSearch()'), false); // NEW
        await run('focusFrames()'); const release = heldQuery; heldQuery = null; await release(); // NEW
    } // NEW
    await until('!!gardenSearch()', 'configured garden settings');
    await run(`window.settingsBody=focusUi.dialog.container.firstChild;gardenSearch().setAttribute('data-focus-search','1');gardenSearch().closest('.trellis-city-picker').querySelector('summary').setAttribute('data-focus-city','1');void 0;`);
    await click('[data-focus-city]'); assert.equal(await run('document.activeElement===gardenSearch()'), true); // NEW
    await type('zzzz-no-matching-city'); assert.equal(await run('gardenSearch().closest(".trellis-city-popup").querySelector(".trellis-city-tree").textContent'), 'No matching cities.'); // CHANGE
    await replaceText('[data-focus-search]', 'Buenos'); // NEW
    await until('gardenSearch().closest(".trellis-city-popup").querySelectorAll(".trellis-city-tree button").length>0', 'filtered city result'); // CHANGE
    console.log('CITY_PICKER_MEASURES:', JSON.stringify(await run(`[gardenSearch().closest('.trellis-city-popup'),...gardenSearch().closest('.trellis-city-popup').querySelectorAll('.trellis-city-tree,.trellis-city-tree details,.trellis-city-tree summary,.trellis-city-tree button')].map(node=>({tag:node.tagName,kind:node.className,width:node.getBoundingClientRect().width,client:node.clientWidth,scroll:node.scrollWidth,inline:node.style.cssText,box:getComputedStyle(node).boxSizing,min:getComputedStyle(node).minWidth,margin:getComputedStyle(node).margin}))`))); // CHANGE: retain bounded, nonprivate layout diagnostics for native overflow failures.
    assert.deepEqual(await run(`(()=>{const popup=gardenSearch().closest('.trellis-city-popup'),tree=popup.querySelector('.trellis-city-tree'),bounds=popup.getBoundingClientRect();return {fits:tree.scrollWidth<=tree.clientWidth+1,insideViewport:bounds.left>=0&&bounds.right<=innerWidth,retryHidden:[...popup.querySelectorAll('button[hidden]')].every(button=>getComputedStyle(button).display==='none')};})()`), { fits: true, insideViewport: true, retryHidden: true }); // CHANGE: verify the inspected popup does not clip results or expose hidden retry controls.
    fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'city-picker-' + pass + '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
    await key('Down');
    const cityResult = await run('({active:!!document.activeElement.closest(".trellis-city-tree"),tag:document.activeElement.tagName,className:document.activeElement.className,open:gardenSearch().closest(".trellis-city-picker").open})');
    assert.equal(cityResult.active, true, JSON.stringify(cityResult)); await key('Enter'); assert.equal(await run('gardenSearch().closest(".trellis-city-picker").open'), false); // CHANGE: activate a real result with native keyboard events.
    assert.equal(await run('settingsBody.isConnected'), true); // NEW
    await click('[data-focus-city]'); await key('Escape'); // NEW
    assert.equal(await run('settingsBody.isConnected'), true, 'Escape closes only the city picker, not Garden Settings'); // NEW
    assert.equal(await run('gardenSearch().closest(".trellis-city-picker").open'), false); // CHANGE
    const cityFocus = await run('({restored:document.activeElement.hasAttribute("data-focus-city"),tag:document.activeElement.tagName,role:document.activeElement.getAttribute("role"),className:document.activeElement.className,attached:!!document.querySelector("[data-focus-city]")})');
    assert.equal(cityFocus.restored, true, JSON.stringify(cityFocus)); // NEW
    await click(await markButton('Edit city data...', 'manage')); await until('focusUi.dialogs.length===2', 'setup City Manager'); // CHANGE
    await run(`[...focusUi.dialog.container.querySelectorAll('label')].find(node=>node.textContent==='City name:').nextElementSibling.setAttribute('data-focus-manager','1');void 0;`); // CHANGE
    await replaceText('[data-focus-manager]', 'Unsaved setup city'); assert.equal(await run('document.querySelector("[data-focus-manager]").value'), 'Unsaved setup city'); // CHANGE
    await click(await markButton('Close', 'setup-manager-close')); await until('focusUi.dialogs.length===1', 'setup parent restored'); // CHANGE
    await click(await markButton('Cancel', 'cancel')); await run('focusFrames()'); // NEW
    assert.equal(await run('focusUi.dialogs.length'), 0); await until('document.activeElement===graph.container', 'editor focus restoration'); // NEW: observe the editor's queued close callback without repairing it.
    assert.equal(await run('createdGarden.getAttribute("unit_system", "")'), ''); // NEW: Cancel must not persist draft settings or city selection.
    // Reopening the same settings manually is the comparison path from the report. // NEW
    await until('[...document.querySelectorAll("button")].some(node=>node.textContent==="Edit Garden Settings" && node.offsetWidth>0)', 'manual settings action'); // NEW
    await click(await markButton('Edit Garden Settings', 'manual', false)); await until('!!gardenSearch()', 'manual settings'); // NEW
    assert.equal(await run('focusUi.dialog.container.querySelector("[data-quickstart-garden]").dataset.quickstartGarden'), await run('createdGarden.id'), 'manual settings reopen the same garden'); // CHANGE: distinguish a selection change from saving the wrong module.
    await run(`focusUi.dialog.container.querySelector('[data-trellis-quickstart="settings-name"]').setAttribute('data-focus-reopened','1');void 0;`); // NEW
    await replaceText('[data-focus-reopened]', 'Reopened'); // NEW
    assert.equal(await run('document.querySelector("[data-focus-reopened]").value'), 'Reopened'); // NEW
    if (pass === 1) { // NEW
        // A hidden Chromium window can focus the select without opening its native menu.
        await click('[data-trellis-quickstart="settings-units"]');
        assert.equal(await run('document.activeElement.value'), 'metric');
        if (await run('document.activeElement.matches("select:open")')) await key('Escape');
        await click('[data-trellis-quickstart="settings-bed-width"]');
        assert.equal(await run('document.activeElement.dataset.trellisQuickstart'), 'settings-bed-width');
        fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'settings.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE: retain the shortened real dialog for visual verification.
        await click(await markButton('OK', 'save')); await until('focusUi.dialogs.length===0', 'settings saved'); // NEW
        console.log('SAVED_GARDEN:', JSON.stringify(await run('({id:createdGarden.id,same:graph.model.getCell(createdGarden.id)===createdGarden,name:graph.model.getCell(createdGarden.id)?.getAttribute("garden_name"),status:focusUi.editor.status,gardens:Object.values(graph.model.cells).filter(c=>c.getAttribute?.("garden_module")==="1").map(c=>({id:c.id,name:c.getAttribute("garden_name"),pending:c.getAttribute("trellis_reference_pending")}))})'))); // CHANGE: summarize saved state without dumping the embedded reference database into the child output buffer.
        assert.equal(await run('graph.model.getCell(createdGarden.id)?.getAttribute("garden_name")'), 'Reopened'); // CHANGE: assert persisted state from the live model.
        await run('window.createdGarden=graph.model.getCell(createdGarden.id);void 0;'); // CHANGE: subsequent assertions use the current collaboration projection after verifying the saved name.
        assert.equal(await run('TrellisPreferences.units(focusUi)'), 'metric');
        assert.equal(await run('createdGarden.value.hasAttribute("unit_system")'), false);
        assert.deepEqual(await run('({width:createdGarden.geometry.width,height:createdGarden.geometry.height})'), { width: 400, height: 800 }); // CHANGE: the production first save applies the metric preset.
        assert.equal(await run('createdGarden.getAttribute("city_id") ?? null'), null); assert.ok(await run('TrellisProjectLocation.read(focusUi)?.city.city_id')); // CHANGE
        await until('[...document.querySelectorAll("button")].some(node=>node.textContent==="Edit Garden Settings" && node.offsetWidth>0)', 'saved garden settings action'); // CHANGE: configured gardens expose the edit action.
        await click(await markButton('Edit Garden Settings', 'saved-manual', false)); await until('!!gardenSearch()', 'saved garden settings'); // CHANGE
        await click(await markButton('Edit city data...', 'saved-manage')); await until('focusUi.dialogs.length===2', 'City Manager'); // CHANGE
        await run(`[...focusUi.dialog.container.querySelectorAll('label')].find(node=>node.textContent==='City name:').nextElementSibling.setAttribute('data-focus-manager','1');void 0;`); // CHANGE
        await replaceText('[data-focus-manager]', 'Manager draft'); assert.equal(await run('document.querySelector("[data-focus-manager]").value'), 'Manager draft'); // CHANGE
        await run('focusFrames()'); assert.equal(await run('document.activeElement.hasAttribute("data-focus-manager")'), true); // CHANGE
        await click(await markButton('Close', 'manager-close')); await until('focusUi.dialogs.length===1', 'parent settings restored'); // CHANGE
        await click(await markButton('Cancel', 'saved-cancel')); // CHANGE
    } else { // NEW
        await click(await markButton('Cancel', 'manual-cancel')); // NEW
    } // NEW
} // NEW

/** Preserve diagnostics on failure and always stop this profile's owned transports. */ // NEW
async function finish(code) { // NEW
    if (closing) return; closing = true; clearTimeout(watchdog); clearInterval(parentControl); // CHANGE
    if(foreground){fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'native-focus.json'),JSON.stringify({...nativeFocus,complete:code===0&&nativeFocus.complete,exitCode:code},null,2));} // NEW
    const emergency = setTimeout(() => { for (const child of children) if (child.exitCode == null) child.kill(); app.exit(code || 1); }, GRACEFUL_SHUTDOWN_MS); // CHANGE: allow the thirty-second coordinator handoff and bounded transport stop.
    try { // NEW
        if (win && !win.isDestroyed()) { // NEW
            fs.mkdirSync(output, { recursive: true }); // NEW
            const trace = await run('window.trellisGardenFocusTrace?.stop()'); // NEW
            const state = await run('({editorStatus:window.focusUi?.editor.getStatus?.(),dialogs:window.focusUi?.dialogs?.length,starterState:window.starterState,setup:!!window.focusUi?.getCurrentFile()?.__trellisStarterSetup,setupBound:!!window.focusUi?.getCurrentFile()?.__trellisStarterSetup?.finish,settingsReady:!!window.graph?.__trellisStarterSettings,referenceReady:!!window.graph?.__trellisReferences,nativeCreationTrace:window.nativeCreationTrace,bodyText:document.body.innerText.slice(-1200),dialogText:window.focusUi?.dialog?.container?.textContent.slice(0,300),modules:window.clusterCounts?.(),rejected:window.focusRejected,errors:window.focusErrors,activeTag:document.activeElement.tagName,activeType:document.activeElement.type,documentFocus:document.hasFocus(),insideDialog:!!window.focusUi?.dialog?.container.contains(document.activeElement),editing:window.graph?.isEditing(),mouseDown:window.graph?.isMouseDown})'); // CHANGE: retain startup and setup diagnostics without serializing reference data.
            fs.writeFileSync(path.join(output, 'trace.json'), JSON.stringify({ stage, windowFocus: win.isFocused(), webFocus: win.webContents.isFocused(), state, databaseEvents, collaborationEvents, preparationEvents, trace }, null, 2)); // CHANGE
            if (code) fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage()).toPNG()); // NEW
        } // NEW
    } catch (error) { console.error('Diagnostic capture:', error.message); } // NEW
    function cleanupResponse(...args) { // CHANGE: approve only known cleanup actions for this disposable profile.
        const options = args.at(-1), response = options?.buttons?.findIndex(label => label === 'Discard Changes' || label === 'Quit anyway' || (code !== 0 && label === 'Close Anyway' && options.message === 'Trellis could not check whether the current document has unsaved changes. Close anyway?')); // CHANGE
        if (!(response >= 0)) throw new Error('Unexpected cleanup dialog: ' + JSON.stringify(options)); // CHANGE
        return response; // CHANGE
    } // CHANGE
    dialog.showMessageBoxSync = cleanupResponse; // CHANGE
    dialog.showMessageBox = async (...args) => ({ response: cleanupResponse(...args) }); // CHANGE
    app.once('will-quit', async event => { event.preventDefault(); clearTimeout(emergency); const alive = [...children].filter(child => child.exitCode == null && child.signalCode == null); console.log('GARDEN_SETTINGS_CLEANUP:', JSON.stringify({ code, ownedChildrenAlive: alive.length })); if(process.env.TRELLIS_SHUTDOWN_DIAG==='1'&&alive.length){const probe=()=>alive.map(child=>{let exists=true;try{process.kill(child.pid,0);}catch(error){exists=error.code!=='ESRCH';}return {pid:child.pid,exitCode:child.exitCode,signalCode:child.signalCode,killed:child.killed,exists};});console.log('OWNED_SHUTDOWN_PROBE:',JSON.stringify(probe()));await delay(4000);console.log('OWNED_SHUTDOWN_LATER:',JSON.stringify(probe()));}app.exit(alive.length ? 1 : code); }); app.quit(); // CHANGE: a success marker cannot hide a transport leak.
} // NEW
(async () => { // NEW
    await initialize(); // NEW
    if (process.env.TRELLIS_SETTINGS_DISCARD === '1') { console.log('GARDEN_EDITOR_DISCARD:passed'); await finish(0); return; } // NEW
    for (const [index, delayed] of (process.env.TRELLIS_SETTINGS_DELAYED_CITIES == null ? [false, true] : [process.env.TRELLIS_SETTINGS_DELAYED_CITIES === '1']).entries()) { await createGarden(index + 1, delayed); await verifyInputs(index + 1); if(foreground){const item=nativeFocus.cases[index];item.final=await observeNativeFocus();item.keyboardPassed=true;fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'native-pass-'+index+'.png'),(await win.webContents.capturePage()).toPNG());} } // CHANGE
    if(foreground)nativeFocus.complete=true; // NEW
    console.log('GARDEN_SETTINGS_FOCUS:passed'); await finish(0); // NEW
})().catch(async error => { console.error(stage + ': ' + (error.stack || error)); console.error('Diagnostics: ' + output); await finish(1); }); // NEW
