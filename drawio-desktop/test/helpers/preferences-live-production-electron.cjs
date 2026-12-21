/** Run the actual desktop entry, navigation guard and preload against one disposable identity. */ // NEW
require('../../src/main/trellis-asset-scheme.cjs'); // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { pathToFileURL } = require('node:url'); // NEW
const { app, session, dialog } = require('electron'), { createFixtureQuit } = require('./electron-shutdown.cjs'); // CHANGE
const { observeRenderer } = require('./renderer-observation.cjs'); // NEW: readiness errors and their diagnostics share the existing bounded observation.
const finish = createFixtureQuit(app, dialog), profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-preferences-live-')); // NEW
console.log('LIVE_PREFERENCES_PROFILE:', profile); // NEW: the parent removes this exact disposable root after owned resources close.
for (const name of ['appData', 'userData', 'documents', 'sessionData']) { const directory = path.join(profile, name); fs.mkdirSync(directory); app.setPath(name, directory); } // NEW
let loginItem = {}; app.setLoginItemSettings = value => { loginItem = value; }; app.getLoginItemSettings = () => loginItem; // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); app.commandLine.appendSwitch('disable-gpu'); // CHANGE: use the same software-rendered Chromium path as the other desktop layout fixtures.
let win, stage = 'startup', reloads = 0, blockedNavigations = 0, recording = false; // CHANGE
const children = new Set(), cp = require('node:child_process'), spawn = cp.spawn; // NEW
cp.spawn = (...args) => { const child = spawn(...args); children.add(child); child.once('exit', () => children.delete(child)); return child; }; require('node:module').syncBuiltinESMExports(); // NEW
app.on('browser-window-created', (_event, created) => { // NEW
    if (win) return; win = created; created.hide(); created.webContents.setBackgroundThrottling(false); // NEW
    created.webContents.on('did-start-navigation', (_e, _url, inPlace, mainFrame) => { if (recording && mainFrame && !inPlace) reloads++; }); // NEW
    created.webContents.on('will-navigate', event => { if (event.defaultPrevented) blockedNavigations++; }); // NEW
    created.webContents.on('console-message', event => { if (event.level === 'error') console.error('LIVE_RENDERER_ERROR:', event.message); }); // NEW
    created.webContents.on('did-fail-load', (_event, code) => console.error('LIVE_LOAD_FAILURE:', code)); // NEW
    created.webContents.on('did-finish-load', () => { void created.webContents.executeJavaScript('if(window.Draw?.loadPlugin)Draw.loadPlugin(ui=>{window.liveTestUi=ui});void 0').catch(() => {}); }); // NEW
}); // NEW
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)); // NEW
const run = source => win.webContents.executeJavaScript(source); // NEW
async function until(source, label, milliseconds = 60000) { // NEW
    stage = label; const deadline = Date.now() + milliseconds; // NEW
    while (Date.now() < deadline) { if (await observeRenderer(win?.webContents, source)) return; await delay(100); } // CHANGE: unfinished navigation cannot accumulate pending evaluations or strand observation.
    console.error('LIVE_READINESS:', await observeRenderer(win?.webContents, '({ready:document.readyState,draw:!!window.Draw,gate:!!window.TrellisIdentityGate,identity:!!window.trellisIdentity,ui:!!window.liveTestUi})', { unavailable: true })); throw Error('Timed out: ' + label); // CHANGE: failed diagnostics obey the same observation budget; all work and watchdog deadlines remain unchanged.
} // NEW
const watchdog = setTimeout(() => { console.error('LIVE_PREFERENCES_TIMEOUT:', stage); finish(1); }, 180000); // NEW
const stop = process.env.TRELLIS_FIXTURE_STOP_FILE, parentControl = stop ? setInterval(() => { if (fs.existsSync(stop)) finish(1); }, 100) : null; // NEW
app.once('will-quit', () => { clearTimeout(watchdog); clearInterval(parentControl); console.log('LIVE_PREFERENCES_CLEANUP:', JSON.stringify({ ownedChildrenAlive: children.size })); }); // NEW
(async () => { // NEW
    await app.whenReady(); session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true })); // NEW
    await import(pathToFileURL(path.resolve(__dirname, '../../src/main/electron.js'))); // NEW
    await until('!!window.Draw?.loadPlugin && !!window.trellisIdentity && !!window.TrellisIdentityGate', 'production scripts'); // CHANGE
    await run('Draw.loadPlugin(ui=>{window.liveTestUi=ui});void 0'); await until('!!window.liveTestUi', 'production renderer'); // NEW // NEW
    if (process.env.TRELLIS_TEST_PROFILE === '1') console.log('LIVE_PREFERENCES_READY'); // NEW: parent-observed launch-to-shipped-renderer readiness, before identity/scenario work.
    stage = 'disposable identity and transport bootstrap'; // NEW: distinguish fixture identity initialization from authenticated preference application.
    await run(`(async()=>{const city=(await trellisGardenLibrary.cities()).cities[0];const created=await trellisIdentity.create({username:'Live Sample',password:'disposable-reload-password',keepLoggedIn:false,homeCityId:city.cityId,license:{version:'3',termsVersion: '3', declaration: 'ordinary',name:'Live Sample',signature:'Live Sample',email:'reload@example.test',oathCompletedAt:new Date().toISOString()}});await trellisIdentity.saveProfile({...created.session,profile:{displayName:'Live Sample'}});})()`); // NEW
    await require('./identity-onboarding.cjs').resumeIdentity(run, until, 'liveTestUi');
    await until('TrellisIdentityGate.isReady(liveTestUi)&&!liveTestUi.openingFile', 'initial authenticated startup'); // NEW
    await until('!TrellisPreferences.editorPreferenceStatus(liveTestUi).pending.length', 'initial preference resources'); // CHANGE
    assert.equal(await run('TrellisPreferences.editorPreferenceStatus(liveTestUi).failed.length===0&&!document.querySelector("[data-personal-preference-warning]")'), true); // CHANGE: detect a visible healthy placeholder under the real stylesheet.
    const filename = path.join(app.getPath('documents'), 'Pending sample.drawio'); // NEW
    fs.writeFileSync(filename, '<mxfile><diagram id="sample" name="Sample"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // NEW
    await run(`(async()=>{await new Promise((resolve,reject)=>liveTestUi.setDatabaseItem(null,[{title:'Live sample library',type:'library',size:24,lastModified:Date.now()},{title:'Live sample library',data:'<mxlibrary>[]</mxlibrary>'}],resolve,reject,['filesInfo','files']));TrellisPreferences.editorSave({formatWidth:420,customLibraries:['LLive%20sample%20library'],version:mxSettings.currentVersion});})()`); // CHANGE: store the library through the inherited database bridge without invoking garden-document validation.
    await until("liveTestUi.formatWidth===420&&!!liveTestUi.sidebar.palettes['LLive%20sample%20library']", 'live preferences before logout'); // CHANGE
    await run('trellisIdentity.lock()'); await until('!!document.querySelector(".trellis-identity-gate input[type=password]")', 'logged-out gate'); // NEW
    await run(`window.pendingLiveOpen=TrellisGardenHome.openRequested(liveTestUi,{path:${JSON.stringify(filename)}});void 0`); // NEW
    recording = true; // NEW
    await run(`(()=>{const form=document.querySelector('.trellis-identity-gate form');form.querySelector('input[type=password]').value='disposable-reload-password';form.requestSubmit();})()`); // NEW
    await until(`window.liveTestUi&&TrellisIdentityGate.isReady(liveTestUi)&&liveTestUi.getCurrentFile()?.fileObject?.path===${JSON.stringify(filename)}&&!liveTestUi.__trellisGardenOpening`, 'authenticated startup and retained file', 90000); // NEW
    assert.equal(reloads, 0); assert.equal(await run('window.pendingLiveOpen'), true); // CHANGE: the original opening promise survives because no renderer is replaced.
    recording = false; const loadedUrl = win.webContents.getURL(); // CHANGE: the following deliberate blocked navigation is independent of preference activity. // NEW
    await run(`location.href='file:///outside-preferences-live-test.html';void 0`).catch(() => {}); await delay(200); // NEW
    assert.equal(win.webContents.getURL(), loadedUrl); assert.equal(blockedNavigations, 1); recording = true; // NEW
    await run('TrellisPreferences.editorSave({autosave:false});TrellisPreferences.applyEditorPreferences(liveTestUi);void 0'); await until('liveTestUi.editor.autosave===false&&!liveTestUi.getCurrentFile().savingFile', 'ordinary autosave disabled'); await delay(200); // CHANGE: keep this synthetic unsaved file stable while asserting preference effects.
    // Plain graph edits require Diagram mode, even for a standalone file.
    await run(`(${require('./diagram-view.cjs')})(liveTestUi.editor.graph)`);
    await until('!liveTestUi.editor.graph.__trellisGeographic.active()', 'Diagram mode');
    stage = 'unsaved text and layout'; // NEW
    const editing = await run(`(()=>{const ui=liveTestUi,g=ui.editor.graph,cell=g.insertVertex(g.getDefaultParent(),null,'Unsaved work',20,20,140,50);g.setSelectionCell(cell);window.liveDraftCell=cell;window.livePreferenceFile=ui.getCurrentFile();window.liveModelXml=mxUtils.getXml(new mxCodec().encode(g.getModel()));window.livePreferenceXml=ui.getFileData();window.livePreferenceGraphXml=mxUtils.getXml(ui.editor.getGraphXml());window.liveUndoLength=ui.editor.undoManager.history.length;g.startEditingAtCell(cell);g.cellEditor.textarea.innerHTML='Unfinished text';TrellisPreferences.editorSave({formatWidth:460,compactMode:true,pageFormat:{width:999,height:888}});TrellisPreferences.applyEditorPreferences(ui);return {editing:g.isEditing(),text:g.cellEditor.textarea.innerHTML,same:ui.getCurrentFile()===livePreferenceFile,xml:ui.getFileData()===livePreferenceXml,undo:ui.editor.undoManager.history.length===liveUndoLength};})()`); // NEW
    assert.deepEqual(editing,{editing:true,text:'Unfinished text',same:true,xml:true,undo:true}); // NEW
    assert.equal(await run('(()=>{const ui=liveTestUi;ui.editor.graph.stopEditing(true);const modified=ui.getCurrentFile().isModified();TrellisPreferences.applyEditorPreferences(ui);return ui.getCurrentFile().isModified()===modified;})()'),true); // CHANGE: compare state across the actual synchronous apply, independently of existing background saves.
    await until('liveTestUi.formatWidth===460&&liveTestUi.compactMode===true', 'layout after natural edit completion'); // NEW

    await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))'); // NEW
    assert.equal(await run('Math.round(liveTestUi.formatContainer.getBoundingClientRect().width)'),460); // NEW: verify actual layout, not just the remembered numeric property.
    assert.deepEqual(await run('({xml:liveTestUi.getFileData()===livePreferenceXml,undo:liveTestUi.editor.undoManager.history.length===liveUndoLength})'),{xml:true,undo:true}); // CHANGE
    await run(`(async()=>{const session=await trellisIdentity.getSession();await trellisIdentity.saveProfile({...session,profile:{displayName:'Updated live sample',aboutMe:'Updated profile description'}});})()`); // CHANGE
    assert.equal(await run('TrellisPreferences.editorPreferenceStatus(liveTestUi).failed.length===0&&!document.querySelector("[data-personal-preference-warning]")'), true); // CHANGE: exercise the reported name/description trigger before intentional resource failures.
    await run("TrellisPreferences.editorSave({customLibraries:['LLive%20sample%20library','LMissing%20sample']});void 0"); // NEW
    await until("TrellisPreferences.editorPreferenceStatus(liveTestUi).failed.includes('customLibraries')",'unavailable optional library'); // NEW
    assert.equal(await run("TrellisPreferences.editorRead().customLibraries.includes('LMissing%20sample')&&!!liveTestUi.sidebar.palettes['LLive%20sample%20library']&&!document.querySelector('.trellis-identity-gate')"),true); // NEW
    assert.equal(await run('(()=>{const notice=document.querySelector("[data-personal-preference-warning]");liveTestUi.getCurrentFile().addAllSavedStatus();return !!notice&&notice.isConnected&&notice.parentNode===liveTestUi.menubarContainer&&!liveTestUi.statusContainer.contains(notice)&&getComputedStyle(notice).display!=="none";})()'), true); // CHANGE: native save-status replacement must not erase genuine failures.
    const originalBounds = win.getBounds(), originalDark = await run('Editor.isDarkMode()'), output = path.resolve(__dirname, '../../.test-artifacts/preference-warnings'); fs.mkdirSync(output, { recursive: true }); // CHANGE
    for (const dark of [false, true]) for (const width of [1200, 480]) { // CHANGE
        win.setSize(width, 900); await run(`liveTestUi.setDarkMode(${dark});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`); // CHANGE
        const geometry = await run('(()=>{const n=document.querySelector("[data-personal-preference-warning]"),r=n.getBoundingClientRect(),m=liveTestUi.menubar.container.getBoundingClientRect(),t=liveTestUi.toolbarContainer.getBoundingClientRect();return {visible:r.height>0,belowMenus:r.top>=m.bottom-1,aboveToolbar:r.bottom<=t.top+1,fitsWidth:r.left>=-1&&r.right<=innerWidth+1,boundedHeight:r.height<=innerHeight*.3+1,buttonsFit:[...n.querySelectorAll("button:not([hidden])")].every(b=>{const x=b.getBoundingClientRect();return x.left>=r.left-1&&x.right<=r.right+1;})};})()'); // CHANGE
        assert.ok(Object.values(geometry).every(Boolean), JSON.stringify({ dark, width, geometry })); fs.writeFileSync(path.join(output, (width < 600 ? 'narrow-' : 'desktop-') + (dark ? 'dark' : 'light') + '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
    } // CHANGE
    win.setBounds(originalBounds); await run(`liveTestUi.setDarkMode(${originalDark});void 0`); // CHANGE
    await run("TrellisPreferences.editorSave({compactMode:'invalid',customFonts:'invalid'});void 0"); await until('TrellisPreferences.editorPreferenceStatus(liveTestUi).issues.filter(issue=>issue.discardable).length===2', 'invalid overrides'); // CHANGE
    await run('TrellisSettings.open(liveTestUi,{tab:"preferences"});void 0');
    await until('!!document.querySelector(".trellis-settings-dialog .trellis-preference-status ul")', 'Settings preference issues'); // CHANGE
    assert.equal(await run('(()=>{const banner=document.querySelector("[data-personal-preference-warning]"),settings=document.querySelector(".trellis-settings-dialog .trellis-preference-status");return !!settings&&banner.querySelector("ul").textContent===settings.querySelector("ul").textContent;})()'), true); // CHANGE
    // EditorUi.hideDialog queues a zero-delay task to return focus to the graph.
    await run('liveTestUi.hideDialog();new Promise(resolve=>setTimeout(resolve,0))');
    win.webContents.focus();
    assert.equal(await run(`(()=>{
        window.discardXml=mxUtils.getXml(new mxCodec().encode(liveTestUi.editor.graph.getModel()));
        window.discardUndo=liveTestUi.editor.undoManager.history.length;
        window.discardModified=liveTestUi.getCurrentFile().isModified();
        const button=[...document.querySelector("[data-personal-preference-warning]").querySelectorAll("button")].find(b=>b.textContent==="Discard invalid preferences");
        button.focus();
        return document.activeElement===button;
    })()`), true, 'Discard receives keyboard focus after Settings closes');
    for (const event of [{ type: 'keyDown', keyCode: 'Return' }, { type: 'char', keyCode: '\r' }, { type: 'keyUp', keyCode: 'Return' }]) win.webContents.sendInputEvent(event);
    await until('!TrellisPreferences.editorPreferenceStatus(liveTestUi).issues.some(issue=>issue.discardable)', 'keyboard discard'); // CHANGE
    assert.equal(await run('(()=>{const bucket=TrellisPreferences.global().bucket("editor",[],{global:true});return !bucket.has("compactMode")&&!bucket.has("customFonts")&&bucket.read("customLibraries").includes("LMissing%20sample")&&mxUtils.getXml(new mxCodec().encode(liveTestUi.editor.graph.getModel()))===discardXml&&liveTestUi.editor.undoManager.history.length===discardUndo&&liveTestUi.getCurrentFile().isModified()===discardModified;})()'), true); // CHANGE
    await run(`new Promise((resolve,reject)=>liveTestUi.setDatabaseItem(null,[{title:'Missing sample',type:'library',size:24,lastModified:Date.now()},{title:'Missing sample',data:'<mxlibrary>[]</mxlibrary>'}],resolve,reject,['filesInfo','files']))`); // NEW
    await run('TrellisPreferences.applyEditorPreferences(liveTestUi,null,{retry:true});void 0'); await until("!!liveTestUi.sidebar.palettes['LMissing%20sample']&&!TrellisPreferences.editorPreferenceStatus(liveTestUi).failed.includes('customLibraries')",'targeted library recovery'); // NEW
    assert.equal(await run('!document.querySelector("[data-personal-preference-warning]")'), true); // CHANGE
    await run("TrellisPreferences.editorSave({customFonts:[{name:'Arial'},{name:'Missing live sample',url:'https://fonts.example.test/unavailable.woff2'}]});void 0"); // NEW
    await until("TrellisPreferences.editorPreferenceStatus(liveTestUi).failed.includes('customFonts')",'unavailable optional font'); // NEW
    assert.equal(await run("TrellisPreferences.editorRead().customFonts.length===2&&liveTestUi.menus.customFonts.some(font=>font.name==='Arial')&&TrellisIdentityGate.isReady(liveTestUi)"),true); // NEW
    await run(`TrellisPreferences.global().bucket('editor',[],{global:true}).patch({language:'fr',ui:'sketch'});TrellisPreferences.editorSave({darkMode:'1'});void 0`); // NEW
    assert.equal(await run("TrellisPreferences.startupRead().includes('sketch')"),false); // NEW
    assert.equal(await run("TrellisPreferences.global().bucket('editor',[],{global:true}).read('ui')"),'sketch'); // NEW
    await run(`(async()=>{const session=await trellisIdentity.getSession();await trellisIdentity.saveProfile({...session,profile:{displayName:'Updated live sample'}})})()`); // NEW
    assert.equal(reloads,0); // NEW
    assert.deepEqual(await run(`(()=>{const ui=liveTestUi,g=ui.editor.graph;ui.getFileData();window.liveBeforeResetXml=ui.getFileData();const modified=ui.getCurrentFile().isModified(),undo=ui.editor.undoManager.history.length;g.setSelectionCell(liveDraftCell);g.startEditingAtCell(liveDraftCell);if(!g.isEditing())throw Error('Reset draft did not start');g.cellEditor.textarea.innerHTML='Reset draft';TrellisPreferences.resetCurrent();TrellisPreferences.applyEditorPreferences(ui);return {xml:ui.getFileData()===liveBeforeResetXml,file:ui.getCurrentFile()===livePreferenceFile,dirty:ui.getCurrentFile().isModified()===modified,undo:ui.editor.undoManager.history.length===undo,editing:g.isEditing(),text:g.cellEditor.textarea.innerHTML};})()`),{xml:true,file:true,dirty:true,undo:true,editing:true,text:'Reset draft'}); // CHANGE: a reset preserves unfinished editing and the synchronous document state.
    await run('liveTestUi.editor.graph.stopEditing(true);void 0'); // NEW
    await until("!TrellisPreferences.editorPreferenceStatus(liveTestUi).pending.length",'live preference reset'); // NEW
    await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))'); // NEW
    assert.equal(await run('liveTestUi.getFileData()===liveBeforeResetXml&&liveTestUi.getCurrentFile()===livePreferenceFile&&mxUtils.getXml(new mxCodec().encode(liveTestUi.editor.graph.getModel()))===liveModelXml'),true); // CHANGE
    await run(`(${require('./diagram-view.cjs')})(liveTestUi.editor.graph)`);
    await require('./right-sidebar-production.cjs')({ run, until, win }); // NEW: exercise persistent tabs through the production renderer and native mouse gestures.
    clearTimeout(watchdog); console.log('LIVE_PREFERENCES_PRODUCTION:passed', JSON.stringify({reloads,blockedNavigations,pendingFileResumed:true,unsavedInputPreserved:true,liveReset:true,optionalLibraryRecovery:true})); finish(0); // NEW
})().catch(error => { console.error('LIVE_PREFERENCES_FAILURE:', stage, error.stack || error.message); finish(1); }); // NEW
