const enterDiagramView = require('./diagram-view.cjs');
const { fullImage } = require('./project-images.cjs'); // NEW: supply a required cover in the isolated creation fixture.
if (process.env.TRELLIS_PHASE5_HIDDEN === '1') require('./phase5-hidden-windows.cjs'); // NEW: install after Electron initialization, before importing the production entry.
require('../../src/main/trellis-asset-scheme.cjs'); // NEW: production protocol privileges must precede app readiness.
/** Smoke the real main process, preload, index, plugin loader, and home controls in an isolated profile. */ // NEW
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GRACEFUL_SHUTDOWN_MS } = require('./electron-shutdown.cjs'); // NEW
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, dialog, session } = require('electron'); // CHANGE
let fixtureLoginItem = { openAtLogin: false }; app.setLoginItemSettings = value => { fixtureLoginItem = { ...value }; }; app.getLoginItemSettings = () => ({ ...fixtureLoginItem }); // NEW: disposable accounts never alter OS sign-in registration.
const childProcess = require('node:child_process'), { syncBuiltinESMExports } = require('node:module'); // NEW
const ownedChildren = new Set(), originalSpawn = childProcess.spawn; // NEW
childProcess.spawn = (...args) => { const child = originalSpawn(...args); if (child.pid != null) ownedChildren.add(child); child.once('exit', () => ownedChildren.delete(child)); child.once('close', () => ownedChildren.delete(child)); return child; }; syncBuiltinESMExports(); // NEW: the isolated helper records actual owned handles for emergency cleanup.
const project = path.resolve(__dirname, '../..');
const physicalMode = process.env.TRELLIS_PHYSICAL_ANDROID_TEST === '1'; // NEW
if (process.platform === 'win32' && !physicalMode && process.env.TRELLIS_PHYSICAL_OBSERVATIONS_TEST !== '1') {
    app.trellisHostedLocalTransport = { loopbackOnly: true, loopbackProtocol: 'tcp' };
}
const diagnosticMode = process.env.TRELLIS_TEST_DEBUG === '1'; if (diagnosticMode) app.commandLine.appendSwitch('remote-debugging-port', '9223'); // NEW: expose only this isolated test window for bounded failure inspection.
const output = path.join(project, '.test-artifacts', 'garden-home-production', String(process.pid)); // CHANGE: each run has independent Chromium database locks.
const resume = physicalMode && process.env.TRELLIS_PHYSICAL_RESUME === '1' ? JSON.parse(fs.readFileSync(path.join(project, '.test-artifacts/android-physical/control.json'), 'utf8')) : null; // NEW
if (resume && (path.dirname(resume.profile) !== require('node:os').tmpdir() || !path.basename(resume.profile).startsWith('trellis-garden-home-production-'))) throw new Error('Resume requires the isolated test profile.'); // NEW
const foldResume = process.env.TRELLIS_SECTION_FOLDS_TEST === 'restore' ? process.env.TRELLIS_SECTION_FOLDS_PROFILE : null; // NEW: a second app process verifies the first process's saved fold choices.
if (process.env.TRELLIS_SECTION_FOLDS_TEST === 'restore' && (!foldResume || path.dirname(path.resolve(foldResume)) !== require('node:os').tmpdir() || !path.basename(foldResume).startsWith('trellis-garden-home-production-'))) throw new Error('Fold restore requires an isolated production smoke profile.'); // NEW
const upgrade = process.env.TRELLIS_UPGRADE_PHASE && require('./license-upgrade-production.cjs');
const mapPhase=process.env.TRELLIS_MAP_PHASE;
const mapProfile=mapPhase && process.env.TRELLIS_MAP_PROFILE;
if(mapPhase && (!['online','offline'].includes(mapPhase) || !mapProfile || path.dirname(path.resolve(mapProfile))!==require('node:os').tmpdir() || !path.basename(mapProfile).startsWith('trellis-garden-home-production-'))) throw Error('Invalid map fixture directory');
const profile = mapProfile || upgrade?.profile || resume?.profile || foldResume || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'trellis-garden-home-production-'));
fs.mkdirSync(output, { recursive: true }); // NEW
for (const name of ['app-data', 'documents', 'session', 'user-data']) fs.mkdirSync(path.join(profile, name), { recursive: true }); // CHANGE
app.setPath('appData', path.join(profile, 'app-data')); // CHANGE
app.setPath('documents', path.join(profile, 'documents')); // CHANGE
app.setPath('userData', path.join(profile, 'user-data')); app.setPath('sessionData', path.join(profile, 'session')); // CHANGE
app.disableHardwareAcceleration(); // CHANGE: retain Chromium's separate GPU process; in-process rendering can stall hidden Windows test windows.
let window, smokeStage = "starting"; // CHANGE
app.on('browser-window-created', (_event, created) => { window = created; created.hide(); created.webContents.on('render-process-gone', (_event, details) => { console.error('Production renderer exited:', details.reason); void cleanup(1); }); created.webContents.on('did-fail-load', (_event, code, description) => console.error('Production load failed:', code, description)); created.webContents.setBackgroundThrottling(false); created.webContents.on('console-message', (_event, details, message) => { if ((details.message||message||'').startsWith('MEMBERSHIP ')) console.log(details.message||message); if ((details.level || details) === 'error' || details === 3) console.error('Renderer:', details.message || message); }); }); // CHANGE: a deliberately hidden test window must retain normal active-editor scheduling.
let controlServer = null, cleanupTask = null; // NEW
/** All test exit paths use production Quit before a last-resort bounded exit. */ // NEW
function cleanup(code) { // NEW
    if (cleanupTask) return cleanupTask; // NEW
    clearTimeout(timeout); clearInterval(parentControl); // CHANGE
    cleanupTask = (async () => { // NEW
        const emergency = setTimeout(() => { console.error('Production smoke cleanup exceeded its bound.'); for (const child of ownedChildren) if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL'); app.exit(code || 1); }, GRACEFUL_SHUTDOWN_MS); emergency.unref(); // CHANGE: allow coordinator handoff followed by the bounded production transport stop.
        if (controlServer) { controlServer.closeAllConnections(); await new Promise(resolve => controlServer.close(resolve)); controlServer = null; } // NEW
        // Only this isolated fixture's documents are approved for discard during cleanup. // NEW
        const confirm = dialog.showMessageBoxSync; dialog.showMessageBoxSync = (...args) => args.at(-1)?.title === 'Confirm' ? 1 : confirm(...args); // NEW
        dialog.showMessageBox = async (...args) => { // CHANGE: unsaved-garden dialogs use Cancel at index zero; choose the intended disposable-profile cleanup by label.
            const options = args.at(-1), response = options?.buttons?.findIndex(label => label === 'Discard Changes' || label === 'Quit anyway'); // CHANGE
            if (!(response >= 0)) throw new Error('Unexpected production cleanup dialog: ' + JSON.stringify(options)); // CHANGE
            return { response }; // CHANGE
        }; // CHANGE
        app.once('will-quit', event => { // CHANGE: drain pending exit notifications before evaluating the actual child count.
            event.preventDefault();
            const alive=()=>[...ownedChildren].filter(child=>child.exitCode==null && child.signalCode==null);
            const pending=alive();
            if(pending.length)console.log('PRODUCTION_DRAIN:',pending.length);
            Promise.all(pending.map(child=>new Promise(resolve=>{child.once('exit',resolve);child.once('close',resolve);}))).then(()=>{
                clearTimeout(emergency);
                const ownedChildrenAlive=alive().length;
                console.log('PRODUCTION_CLEANUP:',JSON.stringify({code,ownedChildrenAlive}));
                app.exit(ownedChildrenAlive?1:code);
            });
        });
        app.quit(); // NEW
    })(); // NEW
    return cleanupTask; // NEW
} // NEW
function smokeTimeout() { console.error('Production smoke timed out at: ' + smokeStage); const snapshot = window?.webContents.executeJavaScript("({body:document.body.innerText.slice(0,2000),queued:window.App?.DrawPlugins?.length,callback:String(window.Draw?.loadPlugin).slice(0,300),status:document.querySelector('.trellis-splash-login-status')?.textContent})"); Promise.race([snapshot, new Promise(resolve => setTimeout(resolve, 2000))]).then(value => console.error('Smoke state:', JSON.stringify(value))).finally(() => cleanup(1)); } // CHANGE // NEW
const timeout = setTimeout(smokeTimeout, mapPhase==='online' ? 2040000 : physicalMode ? 1800000 : process.env.TRELLIS_MEMBERSHIP_QUALIFICATION === '1' ? 360000 : process.env.TRELLIS_COMMUNITY_CREATION_TEST === '1' || process.env.TRELLIS_FIRST_SAVE_TEST === '1' || process.env.TRELLIS_GEOGRAPHIC_TEST === '1' ? 240000 : process.env.TRELLIS_GARDEN_PROJECTS_TEST === '1' ? 180000 : 120000); // CHANGE: allow a full regional download in the live map test.
const stopFile = process.env.TRELLIS_SMOKE_STOP_FILE; // NEW
if (stopFile && (path.basename(stopFile) !== 'stop' || path.dirname(path.dirname(stopFile)) !== require('node:os').tmpdir() || !path.basename(path.dirname(stopFile)).startsWith('trellis-smoke-run-'))) throw new Error('Invalid parent smoke control path.'); // NEW
const parentControl = stopFile ? setInterval(() => { if (fs.existsSync(stopFile)) void cleanup(1); }, 200) : null; parentControl?.unref(); // NEW

/** Bound readiness waits so a broken production loading step reports its location. */ // NEW
async function until(check, label = 'renderer readiness', timeoutMs = 180000) { // CHANGE: short input checks fail promptly while production loading retains its existing bound.
    smokeStage = label; console.log('SMOKE_STAGE:', label); // NEW // CHANGE
    const deadline = Date.now() + timeoutMs; // CHANGE: this production loader can be delayed by unrelated external font requests.
    let result; while (!(result = await check())) { // CHANGE: return the same observed state rather than reading across an asynchronous redraw.
        if (Date.now() > deadline) throw new Error('Timed out waiting for ' + label); // NEW
        await new Promise(resolve => setTimeout(resolve, 200)); // CHANGE
    } // NEW
    return result; // NEW
}
/** The production profile remains untouched; this helper owns every artifact it creates. */ // NEW
async function run() {
    await app.whenReady(); // NEW
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true })); // NEW: external resources cannot delay this isolated UI smoke.
    await import(pathToFileURL(path.join(project, 'src/main/electron.js')));
    await app.whenReady(); await until(async () => !!window, 'initial window creation'); // CHANGE: core script readiness below is independent of blocked external font loads.
    await until(() => window.webContents.executeJavaScript('!!window.Draw?.loadPlugin && !!window.TrellisGardenHome').catch(() => false), 'home scripts'); // CHANGE
    console.log('Production home scripts ready.'); // NEW
    smokeStage = 'editor plugin callback'; // NEW
    const observeEditor = `ui => { window.smokeUi = ui; const loaded = ui.fileLoaded; ui.fileLoaded = function() { const result = loaded.apply(this, arguments); Promise.resolve(result).then(() => { window.smokeInitialFileLoaded = true; }); return result; }; }`; // NEW
    const editorReady = window.webContents.executeJavaScript(`Draw.loadPlugin(${observeEditor});void 0;`); // CHANGE: registration must finish before authentication releases the queued editor callback.
    if (upgrade) {
        await editorReady;
        await upgrade.run(window, until);
        console.log('UPGRADE_RESULT:passed');
        return cleanup(0);
    }
    if (!resume && !foldResume && mapPhase!=='offline') { // CHANGE: every fresh-profile production scenario authenticates before awaiting its first file.
        await editorReady; // NEW: registration completes without waiting for the gated callback.
        // CHANGE: start with a completed signed-out screen. Racing the initial native read can leave a stale login form.
        await until(()=>window.webContents.executeJavaScript("!![...document.querySelectorAll('.trellis-identity-gate-actions button')].find(button=>button.textContent==='Create identity'&&!button.disabled)"),'initial login surface');
        await until(()=>window.webContents.executeJavaScript(`(()=>{
            const button = label => [...document.querySelectorAll('.trellis-identity-gate button')].find(b=>!b.disabled && b.textContent===label);
            if (!button('Back to log in')) button('Create identity')?.click();
            return !!button('Back to log in');
        })()`),'onboarding return action',15000); // CHANGE: wait through the startup overlay before any identity mutation.
        smokeStage = 'quickstart identity bootstrap'; // NEW
        await window.webContents.executeJavaScript(`(async()=>{const catalog=await trellisGardenLibrary.cities(),username=${JSON.stringify(process.env.TRELLIS_SECTION_FOLDS_TEST?'Fold Smoke':'Quickstart Smoke')};const created=await trellisIdentity.create({username,password:'isolated-quickstart-smoke-password',keepLoggedIn:true,homeCityId:catalog.cities[0].cityId,license:{version:'3',termsVersion:'3',declaration:'ordinary',name:username,signature:username,email:'quickstart@example.test',oathCompletedAt:new Date().toISOString()}});await trellisIdentity.saveProfile({...created.session,profile:{displayName:username}});[...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Back to log in').click();})()`); // CHANGE: complete required fixture profile setup before rereading accepted startup state.
        await until(() => window.webContents.executeJavaScript('!!window.smokeUi'), 'authenticated editor callback'); // NEW
    } // NEW
    await editorReady; // NEW
    if (!resume && !foldResume && mapPhase!=='offline') { // CHANGE: the same licensed fixture session releases normal Home and loading scenarios.
        await window.webContents.executeJavaScript('TrellisIdentityGate.ensure(smokeUi)'); // CHANGE
    } // NEW
    await until(() => window.webContents.executeJavaScript('!!window.smokeInitialFileLoaded && !smokeUi.openingFile'), 'initial file load'); // CHANGE: the startup file must finish before the smoke opens its own garden.
    if (process.env.TRELLIS_MARKET_TEST === '1') {
        await require('./development-market-production.cjs')({ window, until });
        console.log('MARKET_RESULT:passed');
        await cleanup(0); return;
    }
    if (process.env.TRELLIS_FIRST_SAVE_TEST === '1') { // NEW: production feedback, recovery and timings share the real authenticated smoke host.
        await require('./first-save-production.cjs')({ window, until, output }); console.log('FIRST_SAVE_RESULT:passed'); await cleanup(0); return; // NEW
    } // NEW
    if (process.env.TRELLIS_PHYSICAL_OBSERVATIONS_TEST === '1') { await require('./observations-physical-production.cjs')({ window, until, profile, app, cleanup, setServer: server => { controlServer = server; } }); return; } // NEW
    if (process.env.TRELLIS_GARDEN_LOADING_TEST === '1') { // CHANGE: the authenticated loading fixture does not use legacy logged-out splash assertions.
        await window.webContents.executeJavaScript('smokeUi.hideDialog();smokeUi.showSplash(true);'); // NEW
        await require('./garden-loading-production.cjs')({ window, until, profile, output }); console.log('GARDEN_LOADING_RESULT:passed'); await cleanup(0); return; // CHANGE
    } // NEW
    if (process.env.TRELLIS_QUICKSTART_SMOKE === '1') { // NEW: keep this authenticated scenario independent of the older logged-out splash fixture.
        await window.webContents.executeJavaScript('smokeUi.hideDialog()'); // NEW
        const result = await require('./quickstart-production.cjs')({ window, until, output }); // NEW
        fs.writeFileSync(path.join(output, 'quickstart-checks.json'), JSON.stringify(result, null, 2)); console.log('QUICKSTART_SMOKE:', JSON.stringify(result)); await cleanup(0); return; // NEW
    } // NEW
    if (process.env.TRELLIS_LIBRARY_LAYOUT_TEST === '1') { await require('./library-layout-production.cjs')({ window, until, output, app }); await cleanup(0); return; } // NEW: verify library layout and real previews without unrelated invitation workflows.
    await window.webContents.executeJavaScript('smokeUi.hideDialog(); smokeUi.showSplash(true);'); // CHANGE: the accepted identity already owns its persisted license; legacy localStorage cannot grant acceptance.
    if(mapPhase) {
        await require('./production-maps-phase.cjs')({window,until,phase:mapPhase,fullImage});
        await cleanup(0);return;
    }
    if (foldResume) { // NEW: verify durable preferences after the previous Electron app has quit completely.
        await until(() => window.webContents.executeJavaScript("document.querySelector('.trellis-splash-account-host .trellis-account-name')?.textContent === 'Fold Smoke'"), 'app restart identity'); // CHANGE
        await window.webContents.executeJavaScript('smokeUi.pickFile()'); // NEW
        await until(() => window.webContents.executeJavaScript('!!smokeUi.__trellisGardenHome.projectsRoot?.__focused'), 'app restart fold preferences'); // NEW
        assert.deepEqual(await window.webContents.executeJavaScript('(()=>{const state=smokeUi.__trellisGardenHome;return {private:state.projectSections.private.hidden,shared:state.projectSections.shared.hidden};})()'), { private: true, shared: false }); // NEW
        const result = { ok: true, appRestartPersistence: true, output }; // NEW
        fs.writeFileSync(path.join(output, 'projects-folded-app-restarted.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        fs.writeFileSync(path.join(output, 'section-folds-checks.json'), JSON.stringify(result, null, 2)); console.log('SECTION_FOLDS_SMOKE:', JSON.stringify(result)); // NEW
        await cleanup(0); return; // NEW
    } // NEW
    const splash = await until(() => window.webContents.executeJavaScript(`(async()=>{const session=await trellisIdentity.getSession();return session&&TrellisIdentityGate.isReady(smokeUi)?{identityId:session.identityId,installed:!!smokeUi.__trellisGardenHome,fieldInstalled:!!smokeUi.__trellisFieldRuntime}:false;})()`), 'authenticated splash status'); // CHANGE: identity-first startup exposes the splash only after accepted onboarding.
    assert.ok(splash.identityId); assert.equal(splash.installed, true); assert.equal(splash.fieldInstalled, true); // CHANGE
    if (process.env.TRELLIS_FILE_OPEN_TEST === '1') { // NEW: exercise native Browse and error dialogs through real desktop IPC.
        let selection = []; const originalPicker = dialog.showOpenDialog; // NEW
        dialog.showOpenDialog = async () => ({ canceled: selection.length === 0, filePaths: selection }); // NEW: only replace native file selection in this isolated profile.
        try { await require('./file-open-production.cjs')({ window, until, profile, project, output, select: paths => { selection = paths; } }); } finally { dialog.showOpenDialog = originalPicker; } // NEW
        console.log('FILE_OPEN_RESULT:passed'); await cleanup(0); return; // NEW
    } // NEW
    if (process.env.TRELLIS_FIRST_OPEN_TEST === '1') { // NEW
        if(!window.webContents.debugger.isAttached())window.webContents.debugger.attach('1.3'); await window.webContents.debugger.sendCommand('Page.enable'); // CHANGE: reuse the hidden-focus session and still fail explicitly on blocking native dialogs.
        let unexpectedDialog = null; window.webContents.debugger.on('message', (_event, method, details) => { if (method === 'Page.javascriptDialogOpening') { unexpectedDialog = details.message; console.error('FIRST_OPEN_NATIVE_DIALOG:', details.message); window.webContents.debugger.sendCommand('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); } }); // NEW
        await require('./first-open-production.cjs')({ window, until }); assert.equal(unexpectedDialog, null, 'Unexpected native dialog: ' + unexpectedDialog); console.log('FIRST_OPEN_PROJECT_RESULT:passed'); await cleanup(0); return; // NEW
    } // NEW
    if (process.env.TRELLIS_HOME_NAVIGATION_TEST === '1') { // NEW: test Home independently of the field-package workflows.
        const result = await require('./home-navigation-production.cjs')({ app, dialog, BrowserWindow, primary: window, profile, until }); // NEW
        fs.writeFileSync(path.join(output, 'home-navigation-checks.json'), JSON.stringify(result, null, 2)); console.log('HOME_NAVIGATION_SMOKE:', JSON.stringify(result)); // NEW
        await cleanup(0); return; // NEW
    } // NEW
    if (process.env.TRELLIS_GARDEN_COMMUNITIES_TEST === '1') { await runCommunitySmoke(); await cleanup(0); return; } // NEW
    if (process.env.TRELLIS_COMMUNITY_CREATION_TEST === '1') { await require('./community-creation-production.cjs')({ window, until, output }); await cleanup(0); return; } // NEW
    if (process.env.TRELLIS_SECTION_FOLDS_TEST === '1') { // NEW: exercise section controls without running unrelated field-package workflows.
        await window.webContents.executeJavaScript('trellisIdentity.getSession()'); // CHANGE: fold persistence uses the already authenticated host session.
        const result = { ok: true, ...await runSectionFoldSmoke(), profile, output }; // NEW
        fs.writeFileSync(path.join(output, 'section-folds-checks.json'), JSON.stringify(result, null, 2)); console.log('SECTION_FOLDS_SMOKE:', JSON.stringify(result)); // NEW
        await cleanup(0); return; // NEW
    } // NEW
    if (process.env.TRELLIS_GARDEN_PROJECTS_TEST === '1') { await runProjectSmoke(); await cleanup(0); return; } // NEW
    if (resume) { // NEW
        await window.webContents.executeJavaScript(`(async()=>{await trellisIdentity.unlock({identityId:${JSON.stringify(resume.identityId)},password:'local-smoke-password'});window.smokeGarden=(await trellisGardenLibrary.list()).gardens.find(g=>g.name==='Production garden');if(!smokeGarden)throw new Error('Missing sample garden.');await TrellisGardenHome.openPath(smokeUi,smokeGarden.path);})()`); // NEW
        await until(() => window.webContents.executeJavaScript('!!Trellis?.users?.getCurrentUser()?.portableIdentityId'), 'restored sample login'); // NEW
        await preparePhysicalDesktop(false); return; // NEW
    } // NEW
    await window.webContents.executeJavaScript(`(async()=>{window.smokeIdentity={session:await trellisIdentity.getSession()};window.smokeGarden=await trellisGardenLibrary.create({fullImage:${JSON.stringify(fullImage)},name:'Production garden'});window.smokeGardenReady=false;window.smokeGardenOpening=TrellisGardenHome.openPath(smokeUi,smokeGarden.path,{starterPending:true}).then(result=>{smokeGardenReady=result;return result;});})()`); // CHANGE: complete real first-opening setup before preview invariants begin.
    await until(()=>window.webContents.executeJavaScript('!!smokeUi.dialog?.container.querySelector("[data-trellis-quickstart=settings-save]")'), 'field fixture starter settings'); // CHANGE
    await until(()=>window.webContents.executeJavaScript("!!Trellis.users.getCurrentUser()?.portableIdentityId && Trellis.sharing.getStatus()?.editingAvailability?.available !== false && Trellis.sharing.getInfo()?.editingAvailability?.available !== false"),'starter membership and coordinator'); // NEW
    await window.webContents.executeJavaScript(`(()=>{const panel=smokeUi.dialog.container,search=panel.querySelector('.trellis-city-popup input'),units=panel.querySelector('[data-trellis-quickstart=settings-units]');panel.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));panel.querySelector('[data-setup-next]').click();panel.querySelector('[data-setup-next]').click();panel.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // CHANGE
    await until(()=>window.webContents.executeJavaScript('smokeGardenReady===true&&!smokeUi.getCurrentFile()?.__trellisStarterSetup'), 'field fixture starter saved'); // CHANGE
    await window.webContents.executeJavaScript('smokeUi.editor.graph.__trellisQuickstart?.close();void 0;'); // CHANGE
    await until(() => window.webContents.executeJavaScript('!!Trellis?.users?.getCurrentUser()?.portableIdentityId'));
    assert.equal(await window.webContents.executeJavaScript('Trellis.users.getCurrentUser().portableIdentityId === smokeIdentity.session.identityId'), true);
    if (process.env.TRELLIS_MEMBERSHIP_TRACE === '1') await window.webContents.executeJavaScript(`(()=>{
        window.traceAccess=(phase,data={})=>console.log('MEMBERSHIP '+JSON.stringify({time:Date.now(),phase,...data}));
        window.addEventListener('unhandledrejection',event=>traceAccess('renderer-rejection',{calls:String(event.reason?.stack||'').split('\\n').slice(1,6).map(line=>line.match(/([\\w-]+\\.js:\\d+):/)?.[1]||'-')})); // NEW
        trellisIdentity.onStatus(v=>{if(v.session?.identityId!==smokeIdentity.session.identityId || v.session?.generation!==smokeIdentity.session.generation)traceAccess('changed',{same:v.session?.identityId===smokeIdentity.session.identityId,generation:v.session?.generation});});
        for(const name of ['trellisUsersSessionChanged','trellisUsersStoreChanged'])window.addEventListener(name,()=>traceAccess(name,{member:!!Trellis.users.getCurrentUser()}));
    })()`); // NEW
    if (process.env.TRELLIS_GEOGRAPHIC_TEST === '1') { await require('./geographic-production.cjs')(window,until); await cleanup(0); return; } // NEW
    if (process.env.TRELLIS_SMOKE_EXIT_MODE === 'failure') throw new Error('Injected production smoke failure after owned transport creation.'); // NEW
    if (process.env.TRELLIS_SMOKE_EXIT_MODE === 'timeout') { smokeTimeout(); return; } // NEW: exercise the real timeout cleanup without waiting two minutes.
    await window.webContents.executeJavaScript(`smokeUi.pickFile();`);
    await until(() => window.webContents.executeJavaScript("document.querySelector('.trellis-projects-root')?.textContent.includes('Production garden')"), 'project browser'); // CHANGE
    const opening = await window.webContents.executeJavaScript("Array.from(document.querySelectorAll('.trellis-projects-section h3')).map(node => (node.querySelector('.trellis-projects-title') || node).textContent)"); // CHANGE: fold symbols are controls, not part of the static section title.
    assert.deepEqual(opening.slice(0, 3), ['All gardens', 'Private gardens', 'Shared gardens']); // CHANGE: assert the current unified browser and its existing category sections.
    await window.webContents.executeJavaScript("Array.from(document.querySelectorAll('.trellis-projects-root button')).find(b => b.textContent === 'Close').click();"); // CHANGE
    assert.equal(await window.webContents.executeJavaScript('smokeUi.getCurrentFile().fileObject.path === smokeGarden.path'), true);
    await window.webContents.executeJavaScript('Trellis.sharing.refresh()'); // CHANGE: load the current collaboration base before authoring fixture cells.
    const field = await window.webContents.executeJavaScript(`(async () => { // NEW: real renderer commands, preview pixels, durable save, and acknowledgment publication.
        const graph = smokeUi.editor.graph, worker = Trellis.users.getCurrentUser();
        const value = attributes => { const node = mxUtils.createXmlDocument().createElement('object'); for (const [name, text] of Object.entries(attributes)) node.setAttribute(name, text); return node; };
        window.smokeRejected = []; graph.model.addListener(mxEvent.CHANGE, (_sender, event) => { const edit = event.getProperty('edit'); if (edit?.__trellisUsersRejected && smokeRejected.length < 8) smokeRejected.push({ reason: edit.__trellisUsersRejectedReason, changes: edit.changes.slice(0, 16).map(change => ({ type: change.constructor?.name, id: change.cell?.id || change.child?.id, attribute: change.attribute })) }); }); // CHANGE: bounded fixture-only permission evidence.
        await (${enterDiagramView})(graph);
        const starterGarden = Object.values(graph.model.cells).find(cell => cell.getAttribute?.('garden_module') === '1'); // CHANGE: normal starter setup already created and accepted this garden.
        const { garden, bed } = graph.__trellisEditContext.apply({ cells: [starterGarden] }, () => { // CHANGE: author the field fixture only after native references and Settings have settled.
            const garden = starterGarden; // CHANGE
            if (graph.model.getCell(garden.id) !== garden) throw new Error('Initial garden insertion failed: ' + JSON.stringify({ id: garden.id, parent: garden.parent?.id, modelCells: Object.keys(graph.model.cells), attrs: garden.value?.outerHTML, root: graph.model.root?.id, defaultParent: graph.getDefaultParent()?.id, admin: Trellis.users.isAdmin(), sharing: Trellis.sharing.context(), status: smokeUi.editor.status })); // CHANGE
            graph.__trellisModules.clusters.revealCell(garden); graph.foldCells(false, false, [garden]); const gardenGeometry = garden.geometry.clone(); gardenGeometry.width = 600; gardenGeometry.height = 400; graph.model.setGeometry(garden, gardenGeometry); // CHANGE: insert children against the full authored container before testing folded rendering.
            const bed = graph.insertVertex(garden, 'smoke-bed', value({ garden_bed: '1', label: 'Blue bed' }), 40, 50, 120, 90, 'fillColor=#0000ff;strokeColor=none;'); // CHANGE
            return { garden, bed }; // CHANGE
        }); // CHANGE
            await new Promise((resolve, reject) => smokeUi.getCurrentFile().save(false, resolve, reject)); // CHANGE: planting creation requires an accepted bed scope.
            const fixture = graph.__trellisEditContext.apply({ cells: [bed] }, () => { // CHANGE
            const proposal = USL.tiler.proposePlantingGeometry({ bedCell: bed, fillAvailableBed: true, spacingXCm: 30, spacingYCm: 30, vegDiameterCm: 15, allowedOverhangPct: 0, offsetXCm: 0, offsetYCm: 0 }); // CHANGE
            const planting = graph.__trellisEditContext.scope('generated-content', () => USL.tiler.createPlantingFromProposal({ moduleCell: garden, proposal, attributes: { label: 'Blue planting group', plant_name: 'Lettuce', plant_abbr: 'LET' } }, { select: false, insideUpdate: true })); // CHANGE
            for (const cell of [planting, ...graph.model.getChildren(planting)]) graph.model.setStyle(cell, (cell.style || '') + ';fillColor=#0000ff;strokeColor=none;'); // CHANGE: use fixed fixture colors for the existing pixel-alignment assertion.
            graph.insertVertex(garden, 'smoke-marker', value({ label: 'Red marker' }), 550, 350, 45, 45, 'fillColor=#ff0000;strokeColor=none;'); // CHANGE
            const unrelated = graph.__trellisModules.createRoleCard(garden, 170, 50); // CHANGE: native role construction owns its profile rows and presentation lifecycle.
            const privateName = (graph.model.getChildren(unrelated) || []).find(cell => /(?:^|;)role_name=1(?:;|$)/.test(cell.style || '')); graph.model.setValue(privateName, 'Unrelated private role'); graph.setCellStyles('fillColor', '#00ff00', [unrelated]); // CHANGE
            const denied = graph.insertVertex(garden, 'smoke-denied', value({ label: 'Denied preview secret' }), 250, 50, 50, 50, 'fillColor=#00ff00;'); // CHANGE
            graph.insertVertex(denied, 'smoke-denied-child', value({ label: 'Denied descendant secret' }), 0, 0, 20, 20); // CHANGE
            const allowedDescendant = graph.insertVertex(denied, 'smoke-allowed-child', value({ label: 'Allowed descendant' }), 25, 25, 20, 20, 'fillColor=#ff0000;'); // CHANGE: explicit child access survives a denied ancestor without revealing that ancestor's label or shape.
            // CHANGE: create the connector after its endpoint scopes are accepted.
            const role = Object.values(graph.model.cells).find(cell => cell.getAttribute?.('trellis_role_user_id') === worker.id && /(?:^|;)role_card=1(?:;|$)/.test(cell.style || '')); if (!role) throw new Error('The native starter administrator role is missing.'); // CHANGE: assign field work to the actual accepted role, without creating a malformed duplicate.
            const taskModule = graph.model.getCell(garden.getAttribute('trellis_task_module_id')); // CHANGE
            const template = graph.__trellisTaskManager.ensureMainBoardInTaskModule(taskModule), board = template.board, lane = template.lanes.TODO; // CHANGE: use the production template and every real workflow lane.
            // CHANGE: create the linked task after accepting its planting and role.
            if (graph.model.getCell(garden.id) !== garden) throw new Error('Garden fixture was not inserted into the live model: ' + JSON.stringify({ id: garden.id, parent: garden.parent?.id, modelCells: Object.keys(graph.model.cells), attrs: garden.value?.outerHTML })); // CHANGE
            return { garden, bed, planting, unrelated, denied, allowedDescendant, role, taskModule, template, board, lane }; // CHANGE
        }); // CHANGE
        const { planting, unrelated, denied, allowedDescendant, role, taskModule, template, board, lane } = fixture; // CHANGE
        await new Promise((resolve, reject) => smokeUi.getCurrentFile().save(false, resolve, reject)); // CHANGE: establish confirmed creation before collecting read-only preview invariants.
        const created = USL.tasks.applySchedulerTaskReplacement({ mode: 'replace', targetGroupId: planting.id, tasks: [{ title: 'Water lettuce group', startISO: '2026-10-01', endISO: '2026-10-01' }] }, { focusCreated: false }); // CHANGE
        const task = graph.model.getCell(created[0]?.cellId); window.smokeTaskId = task.id; // CHANGE
        Trellis.taskCommands.commitCardPatch(task, { workflow_state: 'TODO', assigned_day: '2026-10-01', task_assignee_role_ids_json: JSON.stringify([role.id]) }, { reflow: false }); // CHANGE
        await new Promise((resolve, reject) => smokeUi.getCurrentFile().save(false, resolve, reject)); // CHANGE
        graph.setSelectionCell(task); // CHANGE
        graph.__trellisEditContext.apply({ cells: [garden] }, () => { const edge = new mxCell(value({ label: 'Denied endpoint secret' }), new mxGeometry(), 'edgeStyle=orthogonalEdgeStyle;'); edge.id = 'smoke-denied-edge'; edge.setEdge(true); edge.geometry.relative = true; edge.setTerminal(bed, true); edge.setTerminal(denied, false); graph.addCell(edge, garden); }); // CHANGE
        await new Promise((resolve, reject) => smokeUi.getCurrentFile().save(false, resolve, reject)); // CHANGE
        const originalUsers = graph.__trellisUsers; graph.__trellisUsers = Object.assign(Object.create(originalUsers || Trellis.users), { isAdmin: () => false, getAccessSummary: cell => ({ effectiveOpen: cell !== denied && cell.id !== 'smoke-denied-child' }) }); // CHANGE: exercise per-cell permissions and a connector with a denied endpoint.
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); // CHANGE: settle scheduled module/board normalization before observing rendering-only invariants.
        if (graph.model.getCell(garden.id) !== garden) throw new Error('Garden fixture replaced during scheduled normalization.'); // CHANGE
        const convertImages = smokeUi.editor.convertImages; smokeUi.editor.convertImages = function(svg) { window.smokePreviewSvg = mxUtils.getXml(svg); return convertImages.apply(this, arguments); }; // CHANGE: preserve the actual production SVG on a raster-alignment failure.
        await Trellis.field.snapshot(true); // CHANGE: assign persistent IDs and capture any failure from the first native preview.
        if (graph.model.getCell(garden.id) !== garden) throw new Error('Garden fixture replaced during first preview.'); // CHANGE
        /** Retain bounded public fixture differences when an asynchronous preview changes authored state. */ // CHANGE
        function previewModelChanges(before, after) { // CHANGE
            const index = text => new Map(Array.from(mxUtils.parseXml(text).querySelectorAll('[id]')).map(node => [node.getAttribute('id'), node])); // CHANGE
            const prior = index(before), next = index(after), changes = []; // CHANGE
            for (const id of new Set([...prior.keys(), ...next.keys()])) { // CHANGE
                const a = prior.get(id), b = next.get(id); if (a?.outerHTML === b?.outerHTML) continue; // CHANGE
                const attributes = [...new Set([...Array.from(a?.attributes || []), ...Array.from(b?.attributes || [])].map(attribute => attribute.name))].filter(name => a?.getAttribute(name) !== b?.getAttribute(name)).map(name => ({name,before:a?.getAttribute(name)?.slice(0,100),after:b?.getAttribute(name)?.slice(0,100)})); // CHANGE
                changes.push({id,added:!a,removed:!b,attributes,geometryBefore:a?.querySelector('mxGeometry')?.outerHTML,geometryAfter:b?.querySelector('mxGeometry')?.outerHTML}); if (changes.length === 6) break; // CHANGE
            } return changes; // CHANGE
        } // CHANGE
        const previewChecks = [];
        const foldPreferences = () => JSON.stringify(Object.entries(localStorage).filter(([key]) => key.startsWith('trellis.local-folds.')).sort()); // CHANGE: unrelated background preferences may persist during asynchronous rasterization.
        for (const [scale, mode] of [[0.7, 'current'], [1.4, 'folded'], [1, 'city-hidden']]) { // CHANGE
            graph.view.setScale(scale); graph.view.setTranslate(23, 17); graph.view.validate();
            if (mode === 'folded') graph.foldCells(true, false, [garden]); // CHANGE
            if (mode === 'city-hidden') { graph.model.setVisible(garden, false); graph.view.validate(); } // CHANGE: city filtering removes live states using visibility.
            graph.setSelectionCell(task); // CHANGE: establish the selection being preserved after native fold controls finish changing their own selection.
            const before = mxUtils.getXml(new mxCodec().encode(graph.model)), selection = graph.getSelectionCells().slice(), history = smokeUi.editor.undoManager.indexOfNextAdd, preferences = foldPreferences(), hosts = document.body.children.length; // CHANGE
            const selectionChanges = [], observeSelection = () => { const depth = Error.stackTraceLimit; try { Error.stackTraceLimit = 25; if (selectionChanges.length < 8) selectionChanges.push({ ids: graph.getSelectionCells().map(cell => cell.id), stack: new Error('Preview selection changed').stack }); } finally { Error.stackTraceLimit = depth; } }; graph.getSelectionModel().addListener(mxEvent.CHANGE, observeSelection); // CHANGE: identify the actual selection writer with bounded diagnostics while retaining the native invariant.
            let work; try { work = await Trellis.field.snapshot(true); } finally { graph.getSelectionModel().removeListener(observeSelection); } const preview = work.gardens.find(item => item.id === garden.value.getAttribute('trellis_field_object_id')); // CHANGE: diagnostic observation must also be removed when preview rendering fails.
            window.smokePreviewPng = preview?.png; // CHANGE
            const unchanged = { model: before === mxUtils.getXml(new mxCodec().encode(graph.model)), history: history === smokeUi.editor.undoManager.indexOfNextAdd, preferences: preferences === foldPreferences(), hosts: hosts === document.body.children.length, selection: selection.length === graph.getSelectionCells().length && selection.every((cell, index) => graph.getSelectionCells()[index] === cell) }; // CHANGE
            if (Object.values(unchanged).some(value => !value)) throw new Error('Preview changed editor state: ' + JSON.stringify({ mode, unchanged, modelChanges: previewModelChanges(before, mxUtils.getXml(new mxCodec().encode(graph.model))), selectionChanges, historyBefore: history, historyAfter: smokeUi.editor.undoManager.indexOfNextAdd, edits: smokeUi.editor.undoManager.history.slice(history).map(edit => edit.changes.map(change => ({ type: change.constructor.name, id: change.cell?.id || change.child?.id }))) })); // CHANGE: report bounded fixture-only selection stacks instead of weakening preservation checks.
            if (!preview) throw new Error('Missing garden preview: ' + JSON.stringify({ mode, expected: garden.value.getAttribute('trellis_field_object_id'), gardens: work.gardens.map(item => ({ id: item.id, name: item.name })), liveGardens: Object.values(graph.model.cells).filter(cell => cell.getAttribute?.('garden_module') === '1').map(cell => ({ id: cell.id, fieldId: cell.getAttribute('trellis_field_object_id'), visible: cell.visible, collapsed: cell.collapsed })), sameGraph: graph === smokeUi.editor.graph })); // CHANGE
            if (preview.regions.some(region => region.id === unrelated.value.getAttribute('trellis_field_object_id'))) throw new Error('Preview contains unrelated task data.'); // NEW
            if (preview.regions.some(region => /Denied/.test(region.label))) throw new Error('Preview leaked denied cells or connector endpoints.'); // CHANGE
            if (/Denied|Unrelated|smoke-denied-edge|smoke-denied-child/.test(window.smokePreviewSvg)) throw new Error('Preview SVG leaked private subtree or endpoint content.'); // CHANGE
            if (!preview.regions.some(region => region.id === allowedDescendant.getAttribute('trellis_field_object_id'))) throw new Error('Preview lost an explicitly readable descendant of a denied container.'); // CHANGE
            if (preview.width < 600 || preview.height < 400) throw new Error('Preview cropped the whole garden to a linked object: ' + JSON.stringify({ width: preview.width, height: preview.height, geometry: garden.geometry })); // NEW
            const region = preview.regions.find(item => item.id === planting.value.getAttribute('trellis_field_object_id')); // CHANGE
            if (!region) throw new Error('Missing planting-group preview region: ' + JSON.stringify({ regions: preview.regions.map(item => ({id:item.id,kind:item.kind})), plantingId: planting.id, fieldId: planting.getAttribute('trellis_field_object_id') })); // CHANGE: distinguish missing geometry from an incorrect task target.
            if (region.kind !== 'planting-group') throw new Error('Incorrect planting preview kind: ' + region.kind); // CHANGE
            const fieldTask = work.tasks.find(item => item.title === 'Water lettuce group'); // CHANGE
            if (!fieldTask || fieldTask.locations.join() !== region.id) throw new Error('Task location does not match its planting group: ' + JSON.stringify({ task: fieldTask, linkedTo: task.getAttribute('linkedTo'), group: region.id })); // CHANGE
            const image = await new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = preview.png; });
            const canvas = document.createElement('canvas'); canvas.width = preview.width; canvas.height = preview.height; const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
            const pixel = [...context.getImageData(Math.floor(region.x + region.width * 0.25), Math.floor(region.y + region.height * 0.25), 1, 1).data];
            if (pixel[2] < 240 || pixel[0] > 20 || pixel[1] > 20) throw new Error('Preview region is misaligned: ' + JSON.stringify({ region, pixel, scale, liveStyle: planting.style, effectiveStyle: graph.view.getState(planting)?.style })); // CHANGE
            if (graph.getSelectionCell() !== task) throw new Error('Preview changed editor selection.');
            previewChecks.push({ scale, mode, pixel, wholeGarden: true, plantingGroupLinked: true, permissionsFiltered: true, liveStatePreserved: true }); window.smokeWork = work; // CHANGE
        }
        const svgExport = Graph.prototype.getSvg, hostsBeforeFailure = document.body.children.length; let exportFailed = false; // CHANGE
        try { Graph.prototype.getSvg = function() { if (this !== graph) throw new Error('Injected isolated export failure'); return svgExport.apply(this, arguments); }; await Trellis.field.snapshot(true); } // CHANGE
        catch (error) { if (error.message !== 'Injected isolated export failure') throw error; exportFailed = true; } // CHANGE
        finally { Graph.prototype.getSvg = svgExport; } // CHANGE
        if (!exportFailed || document.body.children.length !== hostsBeforeFailure) throw new Error('Failed preview leaked its render graph or swallowed the export error.'); // CHANGE
        graph.__trellisUsers = originalUsers; graph.model.setVisible(garden, true); // CHANGE
        smokeUi.editor.convertImages = convertImages; // CHANGE
        graph.model.remove(denied); graph.model.remove(graph.model.getCell('smoke-denied-edge')); // CHANGE
        graph.model.remove(unrelated); // CHANGE: remove the privacy fixture before command/Undo checks.
        smokeUi.editor.undoManager.clear(); // CHANGE: save the stable task-board fixture after clearing its creation history.
        await new Promise((resolve, reject) => smokeUi.getCurrentFile().save(false, resolve, reject));
        // CHANGE: the desktop exposes field status only. The isolated provider below applies the saved task update.
        if ((await trellisField.status()).state !== 'automatic') throw Error('The automatic field provider is unavailable.');
        const undo=smokeUi.editor.undoManager;
        Trellis.taskCommands.commitCardPatch(task,{workflow_state:'DONE',completed:'2026-09-30'},{reflow:true,skipAlertPrompt:true});
        await undo.undo();
        if (task.value.getAttribute('workflow_state') !== 'TODO' || !undo.canRedo()) throw Error('Progress Undo failed.');
        await undo.redo();
        if (task.value.getAttribute('workflow_state') !== 'DONE') throw Error('Progress Redo failed.');
        await undo.undo();
        Trellis.taskCommands.commitCardPatch(task, { card_note: 'Undo annotation test' }, { reflow: false }); await undo.undo(); // NEW
        if (task.value.getAttribute('card_note')) throw new Error('Field bookkeeping added an extra desktop Undo step.'); // NEW
        if (!undo.canRedo()) throw new Error('Desktop Undo lost Redo.'); await undo.redo(); // NEW
        if (task.value.getAttribute('card_note') !== 'Undo annotation test') throw new Error('Desktop annotation Redo failed.'); await undo.undo(); // NEW
        await new Promise((resolve, reject) => smokeUi.getCurrentFile().save(false, resolve, reject)); // NEW
        const automaticTarget = Object.values(graph.model.cells).find(cell => cell.getAttribute?.('trellis_field_object_id') === task.getAttribute('trellis_field_object_id')); // CHANGE: stable field identity survives replacement of the collaboration projection's cell objects and IDs.
        const automaticEdit = automaticTarget && Trellis.taskCommands.commitCardPatch(automaticTarget, { card_note: 'Automatic saved desktop edit' }, { reflow: false }); // CHANGE
        if (!automaticEdit || automaticTarget.getAttribute('card_note') !== 'Automatic saved desktop edit') throw new Error('Automatic desktop edit was rejected before publication: ' + JSON.stringify({ automaticEdit, targetFound: !!automaticTarget, sameCell: automaticTarget === task, saving: smokeUi.getCurrentFile().savingFile, collaborationSaving: smokeUi.getCurrentFile().__trellisCollaborativeSaving, tasks: Object.values(graph.model.cells).filter(cell=>cell.getAttribute?.('kanban_card')==='1').map(cell=>({id:cell.id,title:cell.getAttribute('title'),fieldId:cell.getAttribute('trellis_field_object_id')})) })); // CHANGE
        await new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject)); // CHANGE
        const update = { schema: 1, kind: 'task-updates', diagramId: smokeWork.diagramId, workerId: worker.id, operations: [{ id: 'smoke-phone:1', taskId: automaticTarget.getAttribute('trellis_field_object_id'), field: 'progress', value: { state: 'DONE', completedDay: '2026-09-30' }, version: { time: Date.now(), deviceId: 'smoke-phone', counter: 1 } }] }; // CHANGE: issue the phone operation after desktop Undo advances the progress clock.
        return {previewChecks,undoRedoPreserved:true,diagramId:smokeWork.diagramId,workerId:worker.id,update};
    })();`);
    smokeStage='saved field worker and replay'; // NEW
    const {checkFieldProvider}=await import('./membership-field.mjs');
    Object.assign(field,await checkFieldProvider(window,field));
    delete field.update; delete field.diagramId; delete field.workerId; // CHANGE: omit session-specific identifiers from reports.
    fs.writeFileSync(path.join(output, 'home.png'), (await window.webContents.capturePage()).toPNG());
    const result = { ok: true, productionLoading: true, managedCreateAndOpen: true, linkedLogin: true, openingChoice: opening, canceledWithoutReplacement: true, ...field }; fs.writeFileSync(path.join(output, 'checks.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result)); // CHANGE: save the verification record directly rather than depending on Windows console redirection.
    if (physicalMode) { await preparePhysicalDesktop(); return; } // NEW: retain this isolated desktop for the paired phone's automatic round trip.
    await cleanup(0); // CHANGE: verify the real production quit lifecycle.

}
/** Exercise the production section controls with Chromium input and reload persisted renderer state. */ // NEW
async function runSectionFoldSmoke() { // CHANGE: the retained fixture mode now exercises category navigation and persistence.
    const expression = code => window.webContents.executeJavaScript(code); await expression('smokeUi.pickFile()'); // CHANGE
    await until(() => expression('!!smokeUi.__trellisGardenHome.projectsRoot?.__focused'), 'tab controls ready'); // CHANGE
    await expression("smokeUi.__trellisGardenHome.setProjectView('shared')"); const identity = await expression('smokeUi.__trellisGardenHome.session.identityId'); // CHANGE
    const loaded = new Promise(resolve => window.webContents.once('did-finish-load', resolve)); window.webContents.reload(); await loaded; // CHANGE
    await until(() => expression('!!window.Draw?.loadPlugin && !!window.TrellisGardenHome').catch(() => false), 'restarted home scripts'); // CHANGE
    await expression('new Promise(resolve => Draw.loadPlugin(ui => { window.smokeUi = ui; resolve(); }))'); await expression('smokeUi.pickFile()'); // CHANGE
    await until(() => expression('!!smokeUi.__trellisGardenHome.projectsRoot?.__focused'), 'restored tabs'); // CHANGE
    assert.deepEqual(await expression('(()=>{const state=smokeUi.__trellisGardenHome;return {identity:state.session?.identityId,tab:state.projectTab};})()'), { identity, tab: 'shared' }); // CHANGE
    const size = window.getSize(); window.setSize(500, 650); await expression('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
    assert.equal(await expression('(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot;return root.scrollWidth<=root.clientWidth+1;})()'), true); window.setSize(...size); // CHANGE
    await expression('smokeUi.hideDialog()'); return { rendererRestartPersistence: true, compactLayout: true }; // CHANGE
} // CHANGE
/** Hold a real editor with sample tasks; loopback control supports only the test's narrow actions. */ // NEW
async function preparePhysicalDesktop(seed = true) { // CHANGE
    const http = require('node:http'), crypto = require('node:crypto'); // NEW
    await window.webContents.executeJavaScript(`(async () => {
        const graph=smokeUi.editor.graph, role=graph.model.getCell('smoke-role'), board=graph.model.getCell(window.smokeTaskId || 'smoke-task')?.parent?.parent, lane=graph.model.getCell('smoke-lane')||Object.values(graph.model.cells).find(cell=>cell.parent===board&&cell.value?.getAttribute?.('lane_key')==='TODO'); // CHANGE: resumed legacy fixtures and newly created production templates share the same task lane.
        const today=new Date(), day=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
        for(const [id,title] of ${JSON.stringify(seed ? [['phone-progress','Phone watering test'],['phone-note','Phone annotation test']] : [])}) { // CHANGE: resumed tests preserve existing tasks and pending operations.
            const value=mxUtils.createXmlDocument().createElement('object');
            for(const [name,text] of Object.entries({kanban_card:'1',title,workflow_state:'TODO',notes:'Sample data for the Moto G Power physical test.',start:day,end:day,assigned_day:day,task_assignee_role_ids_json:JSON.stringify([role.id]),linkedTo:'smoke-bed'}))value.setAttribute(name,text);
            graph.insertVertex(lane,id,value,10,10,160,100);
        }
        TrellisGardenHome.saveJson=async()=>false;
        ${seed ? 'await Trellis.field.exportWork();' : ''} // CHANGE: resuming must exercise automatic acknowledgment retry without a manual export.
    })();`); // NEW
    if (process.env.TRELLIS_PHYSICAL_LAYOUT_TEST === '1') await window.webContents.executeJavaScript(`(async()=>{ // NEW: migrate only this temporary sample garden for the whole-layout physical test.
        const graph=smokeUi.editor.graph,model=graph.model,bed=model.getCell('smoke-bed'),garden=model.getCell('smoke-garden'),unrelated=model.getCell('smoke-unrelated'); // CHANGE
        graph.setCellStyles('module','1',[garden]); // NEW: legacy sample rectangles need Trellis's actual module style before invoking its planting command.
        if(unrelated)model.remove(unrelated);
        let group=Object.values(model.cells).find(cell=>cell.value?.getAttribute?.('trellis_field_test_group')==='1'); // CHANGE
        const cards=['smoke-task','phone-progress','phone-note'].map(id=>model.getCell(id)).filter(Boolean); // NEW
        model.beginUpdate(); // NEW: creation and reciprocal links form one valid fixture transaction.
        try { // NEW
            if(!group){const geometry=bed.geometry.clone();geometry.width=220;geometry.height=240;model.setGeometry(bed,geometry);group=USL.plantingGroup.createPlantingFromProposal({graph,moduleCell:garden,proposal:{geometry:{x:50,y:60,width:140,height:170},plantCount:1,spacingXCm:30,spacingYCm:30,vegDiameterCm:10,sharedFootprint:true},attributes:{label:'Lettuce planting group',plant_name:'Lettuce',plant_abbr:'LET',trellis_field_test_group:'1',linkedTo:cards.map(card=>card.id).join(',')}},{select:false,insideUpdate:true});} // CHANGE: reuse the production planting command and reciprocal-link contract.
            const groupValue=group.value.cloneNode(true);groupValue.setAttribute('linkedTo',cards.map(card=>card.id).join(','));model.setValue(group,groupValue); // NEW
            for(const card of cards){const value=card.value.cloneNode(true);value.setAttribute('linkedTo',group.id);model.setValue(card,value);} // CHANGE
        } finally { model.endUpdate(); } // NEW
        if(!model.contains(group))throw new Error('The linked test planting did not enter the document.'); // CHANGE
        await (graph.__trellisUsers||Trellis.users).restorePortableLogin(); // NEW: any diagram reload during fixture migration must finish restoring its already-linked identity.
        await Trellis.field.exportWork();
    })()`); // NEW
    const token = crypto.randomBytes(32).toString('hex'); // NEW
    const directory = path.join(project, '.test-artifacts', 'android-physical'); fs.mkdirSync(directory, { recursive: true }); // NEW
    const server = controlServer = http.createServer(async (request, response) => { // NEW
        if (request.headers.authorization !== 'Bearer ' + token) { response.writeHead(403).end(); return; } // NEW
        try { // NEW
            let result; // NEW
            if (request.url === '/pair' && request.method === 'POST') { // NEW
                let body = ''; for await (const chunk of request) { body += chunk; if (body.length > 65536) throw new Error('Request too large.'); } // NEW
                const payload = JSON.parse(body); if (payload.payload?.device?.kind !== 'android') throw new Error('Only the physical Android test request is accepted.'); // NEW
                result = await window.webContents.executeJavaScript('(async()=>trellisIdentity.approvePairRequest({request:' + JSON.stringify(payload) + '}))()'); // NEW
            } else if (request.url === '/state') { // NEW
                result = await window.webContents.executeJavaScript('(async()=>{const work=await Trellis.field.snapshot(false),file=smokeUi.getCurrentFile();return {diagramId:work.diagramId,workerId:work.workerId,tasks:work.tasks,acknowledgments:work.acknowledgments,gardens:work.gardens.length,modified:file.isModified(),conflicted:!!file.inConflictState,saving:!!file.savingFile,status:smokeUi.editor.status};})()'); // CHANGE: retain production save/conflict/error state for physical acknowledgment diagnostics.
            } else if (request.url === '/export' && request.method === 'POST') { // NEW
                await window.webContents.executeJavaScript('Trellis.field.exportWork()'); result = { ok: true }; // NEW
            } else if (request.url === '/stop' && request.method === 'POST') { // NEW
                result = { ok: true }; setTimeout(() => { void cleanup(0); }, 100); // CHANGE: send the control response before shared production cleanup.

            } else throw new Error('Unsupported physical-test action.'); // NEW
            response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(result)); // NEW
        } catch (error) { response.writeHead(500, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ error: error.message })); } // NEW
    }); // NEW
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); // NEW
    const session = await window.webContents.executeJavaScript('trellisIdentity.getSession()'); // NEW
    fs.writeFileSync(path.join(directory, 'control.json'), JSON.stringify({ url: 'http://127.0.0.1:' + server.address().port, token, identityId: session.identityId, username: session.username, password: 'local-smoke-password', profile, userData: app.getPath('userData') }), { mode: 0o600 }); // NEW: this isolated test password never unlocks user identities.
    console.log(JSON.stringify({ physicalDesktopReady: true, identityId: session.identityId, username: session.username, sampleTasks: 2 })); // NEW
} // NEW
run().catch(async error => { // CHANGE: preserve public fixture pixels and vector data before the shared owned-resource cleanup.
    console.error(error); // CHANGE
    try { const opening = await Promise.race([window?.webContents.executeJavaScript('({cover:document.querySelector(".trellis-garden-loading")?.textContent.slice(0,1000),dialog:smokeUi.dialog?.container.textContent.slice(0,1000),creating:!!smokeUi.__trellisGardenHome?.creating,opening:!!smokeUi.__trellisGardenOpening,starter:!!smokeUi.getCurrentFile()?.__trellisStarterSetup,moduleCount:Object.values(smokeUi.editor.graph.model.cells).filter(cell=>cell.getAttribute?.("garden_module")==="1").length})'), new Promise(resolve => setTimeout(resolve, 2000))]); console.error('PRODUCTION_OPENING_STATE:', JSON.stringify(opening)); } catch (_) {} // CHANGE: identify a blocked opening without logging document contents or credentials.
    try { const state = await Promise.race([window?.webContents.executeJavaScript('({rejected:window.smokeRejected,status:smokeUi.editor.status,modified:smokeUi.getCurrentFile()?.isModified(),saving:smokeUi.getCurrentFile()?.savingFile,editable:smokeUi.getCurrentFile()?.isEditable?.(),loggedIn:Trellis.users?.isLoggedIn(),liveTaskNote:smokeUi.editor.graph.model.getCell(window.smokeTaskId)?.getAttribute("card_note"),projectPath:smokeUi.getCurrentFile()?.fileObject?.path,projectStatus:smokeUi.__trellisGardenHome?.projectsStatus?.textContent,creationError:document.querySelector(".trellis-home-open")?.textContent,diagnostics:TrellisContentPolicy?.diagnostics()})'), new Promise(resolve => setTimeout(resolve, 2000))]); console.error('PRODUCTION_FAILURE_STATE:', JSON.stringify(state)); } catch (_) {} // CHANGE: operation diagnostics omit credentials and user document content.
    try { const preview = await Promise.race([window?.webContents.executeJavaScript('({svg:window.smokePreviewSvg,png:window.smokePreviewPng})'), new Promise(resolve => setTimeout(resolve, 2000))]); if (preview?.svg) fs.writeFileSync(path.join(output, 'failed-preview.svg'), preview.svg); if (preview?.png) fs.writeFileSync(path.join(output, 'failed-preview.png'), Buffer.from(preview.png.split(',')[1], 'base64')); } catch (_) {} // CHANGE
    if (diagnosticMode) { clearTimeout(timeout); setTimeout(() => { void cleanup(1); }, 180000).unref(); } else void cleanup(1); // CHANGE
}); // CHANGE

/** Choose the required community city through its actual picker before submitting creation. */ // NEW
async function selectCommunityHome(expression, wait) { // NEW
    await expression("(async()=>{const panel=smokeUi.__trellisGardenHome.activeLibraryDetail,picker=panel.querySelector('.trellis-city-picker');picker.open=true;const city=(await trellisGardenLibrary.cities()).cities[0],search=picker.querySelector('input');search.value=city.name;search.dispatchEvent(new Event('input'));})()"); // NEW
    await wait("!!smokeUi.__trellisGardenHome.activeLibraryDetail.querySelector('.trellis-city-tree button')", 'community home city'); // NEW
    await expression("smokeUi.__trellisGardenHome.activeLibraryDetail.querySelector('.trellis-city-tree button').click()"); // NEW
} // NEW

/** Focused community creation/discovery controls use the real renderer, preload and main process. */ // NEW
async function runCommunitySmoke() { // NEW
    const expression = code => window.webContents.executeJavaScript(code), wait = (code, label) => until(() => expression(code), label); // NEW
    await expression("(async()=>{await trellisGardenLibrary.cities().then(catalog => trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:'Community Smoke',password:'isolated-community-smoke-password'}));TrellisGardenHome.showProjects(smokeUi);})()"); // NEW
    await wait("!!smokeUi.__trellisGardenHome.session&&!![...smokeUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Garden community'&&!b.disabled)", 'community controls'); // NEW
    await expression("(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot;[...root.querySelectorAll('button')].find(b=>b.textContent==='Garden community').click();root.querySelector('input[aria-label=\"Community name\"]').value='Smoke neighborhood';root.querySelector('[aria-label=\"Community description\"]').value='Nearby gardens';root.querySelector('input[aria-label=\"New garden name\"]').value='First community garden';root.querySelector('[aria-label=\"Garden description\"]').value='Orchid volunteers';})()"); // NEW
    await selectCommunityHome(expression, wait); await expression("smokeUi.__trellisGardenHome.activeLibraryDetail.querySelector('form').requestSubmit()"); // CHANGE: community creation requires an explicit catalog home city.
    await wait("(()=>{const state=smokeUi.__trellisGardenHome,error=[...state.projectsRoot.querySelectorAll('[aria-live]')].find(node=>node.style.color.includes('trellis-red'))?.textContent||document.querySelector('.trellis-home-open')?.textContent;if(error)throw new Error(error);return state.communities?.some(c=>c.name==='Smoke neighborhood');})()", 'create community and first garden'); // NEW
    const result = await expression("(()=>{const state=smokeUi.__trellisGardenHome;state.setProjectView('community:'+state.communities[0].id);const group=state.communitiesRows.querySelector('.trellis-community-card');return {community:state.communities[0].name,gardens:state.communities[0].gardens.length,joined:state.communities[0].gardens[0].joined,privateRows:state.privateRows.textContent,description:state.communities[0].gardens[0].description.includes('Orchid volunteers'),administrator:state.communities[0].administrators.includes(state.session.identityId)};})()"); // NEW
    assert.equal(result.community, 'Smoke neighborhood'); assert.equal(result.gardens, 1); assert.equal(result.joined, true); assert.equal(result.description, true); assert.equal(result.administrator, true); assert.doesNotMatch(result.privateRows, /First community garden/); // NEW
    await expression("(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot,search=root.querySelector('input[aria-label=\"Search garden projects\"]');search.value='orchid';search.dispatchEvent(new Event('input'));})()"); // NEW
    assert.match(await expression('smokeUi.__trellisGardenHome.communitiesRows.textContent'), /Smoke neighborhood/); // NEW
    fs.writeFileSync(path.join(output, 'communities.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    window.setSize(500, 650); await expression('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
    assert.equal(await expression('(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot;return root.scrollWidth>root.clientWidth+1;})()'), false); // NEW
    fs.writeFileSync(path.join(output, 'communities-small.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    fs.writeFileSync(path.join(output, 'community-checks.json'), JSON.stringify({ ok: true, ...result, smallWindow: true, output }, null, 2)); console.log('COMMUNITY_SMOKE:', JSON.stringify({ ok: true, ...result, smallWindow: true, output })); // NEW
} // NEW

/** Exercise only production project/identity UI in this helper's temporary profile. */ // NEW
async function runProjectSmoke() { // NEW
    const expression = value => window.webContents.executeJavaScript(value); // NEW
    const wait = (value, label) => until(() => expression(value), label); // NEW
    const capture = async name => { await expression('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'); fs.writeFileSync(path.join(output, name), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); }; // NEW
    const localFolder = path.join(app.getPath('documents'), 'Trellis', 'Local Garden Projects'); fs.mkdirSync(localFolder, { recursive: true }); // NEW
    fs.writeFileSync(path.join(localFolder, 'Local fixture.drawio'), '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'); // NEW
    await wait("document.querySelector('.trellis-splash-actions')?.style.display !== 'none'", 'splash launch reveal'); // NEW
    await capture('splash-authenticated.png'); // CHANGE // NEW
    await expression("document.querySelector('[data-project-launcher=open]').click()"); // NEW
    await wait("document.querySelector('.trellis-projects-root')?.textContent.includes('Local fixture')", 'authenticated local project'); // NEW
    assert.equal(await expression("!!smokeUi.__trellisGardenHome.session?.identityId&&TrellisIdentityGate.isReady(smokeUi)"), true); // CHANGE: the isolated production host completes identity login and licensing before library access.
    await wait("(()=>{const state=smokeUi.__trellisGardenHome,button=[...state.projectsRoot.querySelectorAll('button')].find(button=>button.textContent==='Create Garden Project');return state.session&&!state.creating&&button&&!button.disabled;})()", 'private creation controls ready'); // NEW
    async function confirmStarterSettings() { // CHANGE
        await wait("!!smokeUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-city]')", 'required starter settings'); // CHANGE
        await expression(`(()=>{const dialog=smokeUi.dialog.container,search=dialog.querySelector('[data-trellis-quickstart=settings-city] .trellis-city-popup input'),units=dialog.querySelector('[data-trellis-quickstart=settings-units]');dialog.querySelector('.trellis-location-modes button:first-child').click();search.closest('.trellis-city-picker').open=true;search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // CHANGE
    } // CHANGE
    await expression("(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot;[...root.querySelectorAll('button')].find(b=>b.textContent==='Create Garden Project').click();root.querySelector('input[aria-label=\"Project name\"]').value='Private starter fixture';smokeUi.__trellisGardenHome.creationForm.requestSubmit();})()"); // NEW
    await confirmStarterSettings(); // CHANGE
    await wait("(()=>{const error=document.querySelector('.trellis-home-open');if(error)throw new Error(error.textContent);const graph=smokeUi.editor.graph;return !smokeUi.__trellisGardenHome.creating&&Object.values(graph.model.cells).some(cell=>cell.value?.getAttribute?.('garden_module')==='1');})()", 'private starter creation'); // NEW
    const starter = await expression("(()=>{const cells=Object.values(smokeUi.editor.graph.model.cells);return ['garden_module','team_module','task_module','roadmap_module'].map(flag=>cells.filter(cell=>cell.value?.getAttribute?.(flag)==='1').length);})()"); // NEW
    assert.deepEqual(starter, [1, 1, 1, 1]); // NEW
    await expression("TrellisGardenHome.showProjects(smokeUi,{focus:'open'});smokeUi.__trellisGardenHome.setProjectView('private')"); // CHANGE: the confirmed settings already saved the project.
    await expression("smokeUi.__trellisGardenHome.projectLoadHeaders.private.reload.click()"); // CHANGE: refresh the library snapshot after the starter save.
    await wait("smokeUi.__trellisGardenHome.privateRows?.textContent.includes('Private starter fixture')&&smokeUi.__trellisGardenHome.libraryProjects.some(project=>project.name==='Private starter fixture'&&project.userCount===1)", 'private project listing'); // CHANGE
    await capture('projects-private.png'); // CHANGE // NEW
    assert.equal(await expression("smokeUi.__trellisGardenHome.projectsRoot.textContent.includes('Remove from this device') || smokeUi.__trellisGardenHome.projectsRoot.textContent.includes('Keep available offline')"), false); // NEW
    assert.equal(await expression("[...smokeUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].every(button=>button.classList.contains('trellis-button')||button.dataset.trellisButtonException==='help')"), true); // CHANGE
    await expression("(()=>{const row=[...smokeUi.__trellisGardenHome.privateRows.querySelectorAll('.trellis-home-garden')].find(row=>row.textContent.includes('Private starter fixture'));row.querySelector('.trellis-project-menu>summary').click();[...row.querySelectorAll('button')].find(button=>button.textContent==='Move to Trash…').click();})()"); // CHANGE
    await wait("document.querySelector('.trellis-project-confirmation')?.textContent.includes('Pending invitations')", 'private deletion confirmation'); // CHANGE
    const confirmation = await expression("(()=>{const state=smokeUi.__trellisGardenHome,prompt=state.confirmation,button=prompt.controls.firstChild;return {stacked:smokeUi.dialogs.at(-1).container.firstChild===prompt.panel&&smokeUi.dialogs.some(dialog=>dialog.container.firstChild===state.projectsRoot),focusedCancel:document.activeElement.textContent==='Cancel',inertLibrary:state.projectsRoot.inert,color:getComputedStyle(button).color,background:getComputedStyle(button).backgroundColor};})()"); // CHANGE: allow unrelated preexisting host dialogs while checking actual ownership.
    console.log('PROJECT_CONFIRMATION:', JSON.stringify(confirmation)); await capture('projects-delete-confirmation.png'); // CHANGE: preserve rendered evidence before assertions.
    assert.equal(confirmation.stacked, true); assert.equal(confirmation.focusedCancel, true); assert.equal(confirmation.inertLibrary, true); assert.equal(confirmation.color, 'rgb(255, 255, 255)'); assert.equal(confirmation.background, 'rgb(185, 28, 28)'); // CHANGE
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // CHANGE
    await wait("document.activeElement===smokeUi.__trellisGardenHome.confirmation.controls.firstChild", 'confirmation keyboard containment'); // CHANGE
    const originalSize = window.getSize(); window.setSize(500, 480); await new Promise(resolve => setTimeout(resolve, 250)); // CHANGE
    const promptSize = await expression("(()=>{const panel=document.querySelector('.trellis-project-confirmation'),rect=panel.parentNode.getBoundingClientRect();return {inside:rect.left>=0&&rect.top>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight,overflow:panel.scrollWidth>panel.clientWidth+1};})()"); // CHANGE
    assert.equal(promptSize.inside, true); assert.equal(promptSize.overflow, false); await capture('projects-delete-confirmation-small.png'); // CHANGE
    window.setSize(...originalSize); await new Promise(resolve => setTimeout(resolve, 250)); // CHANGE
    await capture('projects-delete-confirmation.png'); // NEW
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); // CHANGE
    await wait("!smokeUi.__trellisGardenHome.confirmation&&document.activeElement?.getAttribute('data-project-focus')?.endsWith(':menu')", 'confirmation cancellation and restored focus'); // CHANGE
    await expression("(()=>{const row=[...smokeUi.__trellisGardenHome.privateRows.querySelectorAll('.trellis-home-garden')].find(row=>row.textContent.includes('Private starter fixture'));row.querySelector('.trellis-project-menu>summary').click();[...row.querySelectorAll('button')].find(button=>button.textContent==='Move to Trash…').click();})()"); // CHANGE
    await wait("document.querySelector('.trellis-project-confirmation')?.textContent.includes('Pending invitations')", 'reopened deletion confirmation'); // CHANGE
    await expression("[...document.querySelectorAll('.trellis-project-confirmation button')].find(button=>button.textContent==='Move to Trash'||button.textContent==='Save and move to Trash').click()"); // CHANGE
    await wait("!smokeUi.__trellisGardenHome.privateRows.textContent.includes('Private starter fixture')&&!document.querySelector('.trellis-project-confirmation')", 'private project removed from list'); // CHANGE
    await expression("[...smokeUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(button=>button.textContent==='Trash').click()"); // NEW
    await wait("!smokeUi.__trellisGardenHome.trashSection.hidden&&smokeUi.__trellisGardenHome.trashRows.textContent.includes('Private starter fixture')", 'retained project in Trash'); // NEW
    await capture('projects-trash.png'); // NEW
    await expression("smokeUi.__trellisGardenHome.trashRows.querySelector('button').click()"); // NEW
    await wait("smokeUi.__trellisGardenHome.trashRows.textContent.includes('Trash is empty')", 'private restoration'); // NEW
    await expression("smokeUi.__trellisGardenHome.projectTabs.private.click()"); // NEW
    await wait("smokeUi.__trellisGardenHome.privateRows.textContent.includes('Private starter fixture')", 'restored project in active list'); // NEW
    await wait("(()=>{const state=smokeUi.__trellisGardenHome,button=[...state.projectsRoot.querySelectorAll('button')].find(button=>button.textContent==='Garden community');return state.session&&!state.creating&&button&&!button.disabled;})()", 'community creation controls ready'); // CHANGE
    await expression("(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot;[...root.querySelectorAll('button')].find(b=>b.textContent==='Garden community').click();root.querySelector('input[aria-label=\"Community name\"]').value='Fixture neighborhood';const select=root.querySelector('select[aria-label=\"Garden project\"]');select.value='__new';select.dispatchEvent(new Event('change'));root.querySelector('input[aria-label=\"New garden name\"]').value='Shared starter fixture';})()"); // CHANGE
    await selectCommunityHome(expression, wait); await expression("smokeUi.__trellisGardenHome.activeLibraryDetail.querySelector('form').requestSubmit()"); // CHANGE: community creation requires an explicit catalog home city.
    await confirmStarterSettings(); // CHANGE
    await wait("(()=>{const state=smokeUi.__trellisGardenHome,error=[...state.projectsRoot.querySelectorAll('[aria-live]')].find(node=>node.style.color.includes('trellis-red'))?.textContent||document.querySelector('.trellis-home-open')?.textContent;if(error)throw new Error(error);return state.communities?.some(c=>c.name==='Fixture neighborhood')&&!state.actionPanel?.isConnected;})()", 'community first garden creation'); // CHANGE: surface errors retained after setup replaced the original form.
    await expression("smokeUi.hideDialog();Promise.resolve(smokeUi.actions.get('trellisShareGardenProject').funct())"); // NEW: community creation keeps the existing explicit invitation action available.
    await wait("(()=>{const error=document.querySelector('.trellis-home-open');if(error)throw new Error(error.textContent);return !!document.querySelector('input[placeholder=\"Recipient email\"]');})()", 'existing invitation handoff'); // NEW
    await capture('projects-invite.png'); // CHANGE // NEW
    await expression("[...smokeUi.dialog.container.querySelectorAll('button')].find(button=>button.textContent==='Cancel').click()"); // CHANGE: target the active invitation dialog, not retained forms underneath it.
    await wait("!smokeUi.dialog?.container?.querySelector('input[placeholder=\"Recipient email\"]')", 'invitation canceled'); // NEW
    await expression("if(smokeUi.dialog?.container?.textContent.includes('Invite to garden project'))smokeUi.hideDialog()"); // NEW: cancel the retained scope selector as well before editing the canvas fixture.
    smokeStage = 'collaborator fixture and saved city'; // NEW
    await expression("(async()=>{const graph=smokeUi.editor.graph;const created={ok:true,user:{id:'fixture-collaborator',name:'Fixture collaborator',portableIdentityId:'fixture-collaborator-identity',admin:false,disabled:false}};const roster=Trellis.users._test.readStore();roster.users.push(created.user);Trellis.users._test.writeStore(roster);if(!created.ok)throw new Error(created.reason);const admin=Trellis.users.setUserAdmin(created.user.id,true);if(!admin.ok)throw new Error(admin.reason);await Trellis.sharing.settleObjectEdits();const catalog=await trellisGardenLibrary.cities();if(!catalog.cities.length)throw new Error('Missing bundled city catalog');const city=catalog.cities[0];await trellisGardenLibrary.setReferenceCity({cityId:city.cityId});const garden=Object.values(graph.model.cells).find(cell=>cell.value?.getAttribute?.('garden_module')==='1'),value=garden.value.cloneNode(true);value.setAttribute('city_id',city.cityId);graph.model.setValue(garden,value);if(graph.model.getCell(garden.id).getAttribute('city_id')!==city.cityId)throw new Error('The fixture city edit was rejected before saving.');await new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject));TrellisGardenHome.showProjects(smokeUi,{focus:'open'});})()"); // NEW
    await wait("(()=>{const state=smokeUi.__trellisGardenHome;if(!state.selectedCommunityId&&state.communities.length)state.setProjectView('community:'+state.communities[0].id);if(state.projectsStatus.textContent)throw new Error(state.projectsStatus.textContent);return state.communitiesRows?.querySelector('.trellis-home-garden')&&state.communitiesRows.textContent.includes('2 users');})()", 'membership classification'); // CHANGE: directory discovery can arrive before the locally refreshed membership/projection.
    assert.match(await expression('smokeUi.__trellisGardenHome.communitiesRows.textContent'), /2 users/); // NEW
    assert.match(await expression('smokeUi.__trellisGardenHome.communitiesRows.textContent'), /Fixture neighborhood/); // CHANGE


    const controlPosition = await expression("(()=>{const row=smokeUi.__trellisGardenHome.communitiesRows.querySelector('.trellis-home-garden'),button=row.querySelector('[data-project-focus$=\":open\"]');return {left:button.getBoundingClientRect().left,top:button.getBoundingClientRect().top};})()"); // NEW
    await expression("smokeUi.__trellisGardenHome.communitiesRows.querySelector('.trellis-project-menu').open=true;new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))"); // NEW
    const expandedPosition = await expression("(()=>{const button=smokeUi.__trellisGardenHome.communitiesRows.querySelector('[data-project-focus$=\":open\"]');return {left:button.getBoundingClientRect().left,top:button.getBoundingClientRect().top};})()"); // NEW
    assert.ok(Math.abs(controlPosition.left-expandedPosition.left)<1); // NEW
    await expression("(()=>{const row=smokeUi.__trellisGardenHome.communitiesRows.querySelector('.trellis-home-garden'),more=[...row.querySelectorAll('details')].find(node=>node.classList.contains('trellis-project-menu'));more.open=true;[...row.querySelectorAll('button')].find(button=>button.textContent==='Rename').click();})()"); // NEW
    await wait("smokeUi.dialog?.container?.querySelector('input')?.value==='Shared starter fixture'", 'application rename dialog'); // NEW
    await expression("(()=>{const dialog=smokeUi.dialog.container;dialog.querySelector('input').value='Renamed shared starter fixture';[...dialog.querySelectorAll('button')].find(button=>button.textContent==='Rename').click();})()"); // NEW
    await wait("smokeUi.__trellisGardenHome.communitiesRows?.textContent.includes('Renamed shared starter fixture')", 'project metadata rename'); // NEW
    await wait("smokeUi.getCurrentFile().fileObject.name==='Renamed shared starter fixture.drawio'&&smokeUi.editor.graph.getModel().getCell('1').getAttribute('trellis_project_name')==='Renamed shared starter fixture'", 'shared filename and editor baseline'); // NEW
    await expression("(()=>{const file=smokeUi.getCurrentFile();file.__smokeAutosave=file.isAutosave;file.isAutosave=()=>false;const graph=smokeUi.editor.graph,garden=Object.values(graph.model.cells).find(cell=>cell.value?.getAttribute?.('garden_module')==='1'),value=garden.value.cloneNode(true);value.setAttribute('naming_test_note','unsaved garden detail');graph.model.setValue(garden,value);const row=smokeUi.__trellisGardenHome.communitiesRows.querySelector('.trellis-home-garden');row.querySelector('.trellis-project-menu').open=true;[...row.querySelectorAll('button')].find(button=>button.textContent==='Edit my suffix').click();const field=document.querySelector('input[aria-label=\"My suffix\"]');field.value='Coordinator: west';field.dispatchEvent(new Event('input'));[...document.querySelectorAll('.trellis-project-action button')].find(button=>button.textContent==='Save suffix').click();})()"); // NEW
    await wait("smokeUi.getCurrentFile().fileObject.name==='Renamed shared starter fixture - Coordinator- west.drawio'&&!document.querySelector('input[aria-label=\"My suffix\"]')", 'personal filename update with an unsaved draft'); // NEW
    assert.equal(await expression("smokeUi.getCurrentFile().isModified()&&Object.values(smokeUi.editor.graph.model.cells).some(cell=>cell.value?.getAttribute?.('naming_test_note')==='unsaved garden detail')"), true); // NEW
    await expression("(async()=>{const file=smokeUi.getCurrentFile();file.isAutosave=file.__smokeAutosave;delete file.__smokeAutosave;await new Promise((resolve,reject)=>file.save(false,resolve,reject));})()"); // NEW
    const savedNaming = await expression("(async()=>{const file=smokeUi.getCurrentFile(),xml=(await fsBridge.readText(file.fileObject.path)).data;return {path:file.fileObject.path,saved:xml.includes('unsaved garden detail'),privateSuffix:xml.includes('Coordinator: west'),display:file.__trellisDisplayName,title:document.title};})()"); // NEW
    assert.equal(savedNaming.saved, true); assert.equal(savedNaming.privateSuffix, false); assert.equal(savedNaming.display, 'Renamed shared starter fixture - Coordinator: west'); assert.match(savedNaming.title, /Coordinator: west/); // NEW
 // NEW
    assert.equal(await expression("smokeUi.__trellisGardenHome.activeLibraryDetail===null"), true); // CHANGE: direct actions return to the existing results after suffix editing.
    const geometry = await expression("(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot,input=root.querySelector('input[aria-label=\"Search garden projects\"]');input.focus();input.value='starter';input.dispatchEvent(new Event('input'));return {oneScroll:!root.querySelector('.trellis-home-list'),search:input.value};})()"); assert.equal(geometry.oneScroll, true); // NEW
    await expression("smokeUi.__trellisGardenHome.projectLoadHeaders.communities.reload.click()"); // NEW
    await wait("smokeUi.__trellisGardenHome.communitiesRows?.textContent.includes('2 users')", 'project refresh'); // NEW
    assert.equal(await expression("document.activeElement?.getAttribute('aria-label')"), 'Search garden projects'); // NEW
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // NEW
    await wait("document.activeElement?.tagName==='BUTTON'", 'keyboard navigation'); // NEW
    window.setSize(500, 650); await new Promise(resolve => setTimeout(resolve, 250)); // NEW
    const small = await expression("(()=>{const root=smokeUi.__trellisGardenHome.projectsRoot,rect=root.getBoundingClientRect();return {width:rect.width,height:rect.height,viewportWidth:innerWidth,viewportHeight:innerHeight,horizontalOverflow:root.scrollWidth>root.clientWidth+1};})()"); // NEW
    assert.equal(small.horizontalOverflow, false); assert.ok(small.width <= small.viewportWidth); assert.ok(small.height <= small.viewportHeight); // NEW
    await capture('projects-small.png'); // CHANGE // NEW
    await expression("[...smokeUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(button=>button.textContent==='Close').click();smokeUi.showSplash(true)"); // NEW
    await wait("document.querySelector('.trellis-splash-account-host .trellis-account-name')?.textContent==='Project Smoke'", 'splash identity indication'); // CHANGE
    await capture('splash-signed-in.png'); // CHANGE // NEW
    const result = { ok: true, splashIdentityStatus: true, signedOutLocalFiles: true, relocatedIdentityControls: true, starter, invitationHandoff: true, membershipClassification: true, communityGrouping: true, metadataRename: true, personalFilename: true, suffixPrivacy: true, unsavedEditPreserved: true, trashAndRestore: true, keyboardNavigation: true, smallWindow: small, output }; // CHANGE
    fs.writeFileSync(path.join(output, 'projects-checks.json'), JSON.stringify(result, null, 2)); console.log('PROJECTS_SMOKE:', JSON.stringify(result)); // NEW
} // NEW
