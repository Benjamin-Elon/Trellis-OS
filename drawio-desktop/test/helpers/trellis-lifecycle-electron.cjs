if (process.env.TRELLIS_PHASE5_HIDDEN === '1') require('./phase5-hidden-windows.cjs'); // NEW: install after Electron initialization, before importing the production entry.
require('../../src/main/trellis-asset-scheme.cjs'); // NEW: production protocol privileges must precede app readiness.
/** Exercise the production main process with throwaway profiles and hidden windows. */ // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const os = require('node:os'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, dialog, ipcMain, Menu, session } = require('electron'); // CHANGE
const { createFixtureQuit } = require('./electron-shutdown.cjs'); // NEW
const quitFixture = createFixtureQuit(app, dialog); // NEW
const profile = process.env.TRELLIS_LIFECYCLE_PROFILE; // NEW
const mode = process.env.TRELLIS_LIFECYCLE_MODE || 'quit'; // NEW
if (!profile || path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('trellis-lifecycle-')) throw new Error('Only an isolated lifecycle profile is accepted.'); // NEW
if (mode.startsWith('development-')) {
    const { Tray } = require('electron');
    const setMenu = Tray.prototype.setContextMenu;
    let tray;
    process.on('message', message => {
        if (message === 'fixture:close') windows[0].close();
    });
    Tray.prototype.setContextMenu = function(menu) {
        const result = setMenu.call(this, menu);
        if (!tray) {
            tray = this;
            process.send('fixture:tray');
        }
        return result;
    };
    app.once('will-quit', () => {
        if (tray) console.log('LIFECYCLE_TRAY_DISPOSED: ' + tray.isDestroyed());
    });
    let approvals = 0;
    dialog.showMessageBox = async (...args) => {
        const { title, buttons } = args.at(-1);
        if (title === 'Keep sharing available') return { response: buttons.indexOf('Quit anyway') };
        if (title !== 'Unsaved garden changes') throw Error('Unexpected dialog during development restart: ' + title);
        const choice = ++approvals === 1 ? 'Cancel' : mode === 'development-save' ? 'Save and Close' : 'Discard Changes';
        console.log('LIFECYCLE_PROMPT: ' + choice);
        return { response: buttons.indexOf(choice) };
    };
}
for (const name of ['app-data', 'documents', 'user-data', 'session-' + process.pid]) fs.mkdirSync(path.join(profile, name), { recursive: true }); // NEW
app.setPath('appData', path.join(profile, 'app-data')); app.setPath('documents', path.join(profile, 'documents')); // NEW
app.setPath('userData', path.join(profile, 'user-data')); app.setPath('sessionData', path.join(profile, 'session-' + process.pid)); // NEW
app.disableHardwareAcceleration(); // CHANGE: keep Chromium's normal separate GPU process for deterministic hidden-window startup.
const windows = [], initializedWindows = new Set(), readinessCleanups = new Set(); let quitStarted = false, quitTimer; // CHANGE
app.on('second-instance', () => { setImmediate(() => process.stdout.write('LIFECYCLE_REUSED: ' + windows.filter(win => !win.isDestroyed()).length + '\n')); }); // NEW: acknowledge the owner processing a relaunch without depending on a delay.
dialog.showErrorBox = (title, message) => { console.error('LIFECYCLE_ERROR:', title, message); }; // NEW
dialog.showMessageBoxSync = (_window, options) => options.title === 'Confirm' ? 1 : 0; // NEW: only isolated sample documents are discarded.
process.on('uncaughtException', error => { console.error('LIFECYCLE_UNCAUGHT:', error.stack); app.exit(1); }); // NEW
process.on('unhandledRejection', error => { console.error('LIFECYCLE_UNHANDLED:', error.stack || error); quitFixture(1); }); // CHANGE
const bound = setTimeout(() => { console.error('LIFECYCLE_TIMEOUT'); quitFixture(1); }, mode === 'hold' ? 90000 : 60000); // CHANGE: failure exits retain the full graceful shutdown budget.
function quit() { if (quitStarted) return; quitStarted = true; mode === 'close' && windows[0] && !windows[0].isDestroyed() ? windows[0].close() : app.quit(); } // NEW
app.on('quit', () => console.log('LIFECYCLE_NATIVE_QUIT')); // NEW
app.on('will-quit', () => { // CHANGE: remove pending per-window listeners even when startup or shutdown fails.
    clearTimeout(bound); clearTimeout(quitTimer); clearInterval(control); // CHANGE
    for (const cleanup of readinessCleanups) cleanup(); // CHANGE
    console.log('LIFECYCLE_EXIT:', JSON.stringify({ ready: windows.length > 0 && initializedWindows.size === windows.length, windows: windows.length, initialized: initializedWindows.size, alive: windows.filter(win => !win.isDestroyed()).length, handles: process._getActiveHandles().map(handle => handle.constructor.name) })); // CHANGE
}); // CHANGE
/** Observe the same document-load and sender-scoped app signals used by production startup. */ // CHANGE
function watchWindowReadiness(win) { // CHANGE
    const contents = win.webContents, contentsId = contents.id; let loaded = false, appReady = false; // CHANGE
    const cleanup = () => { ipcMain.removeListener('app-load-finished', receive); contents.removeListener('did-finish-load', didLoad); win.removeListener('closed', closed); readinessCleanups.delete(cleanup); }; // CHANGE
    const finish = () => { // CHANGE
        if (win.isDestroyed() || !loaded || !appReady) return; // CHANGE
        initializedWindows.add(contentsId); cleanup(); process.stdout.write('LIFECYCLE_READY: ' + contentsId + '\n'); // CHANGE: machine-readable IDs must not acquire FORCE_COLOR numeric formatting.
        if (mode === 'development-save' || mode === 'development-discard' || mode === 'development-file') {
            authenticateDocumentFixture(win).then(async () => {
                if (mode !== 'development-file') return editDevelopmentGarden(win);
                process.send('fixture:opened');
            }).catch(error => {
                console.error('LIFECYCLE_ERROR:', error.stack); quitFixture(1);
            });
        }
        else if (mode.startsWith('development-')) return;
        else if (mode === 'draft-recovery') { authenticateDocumentFixture(win).then(() => verifyDraftRecovery(win)).then(quit).catch(error => { console.error('LIFECYCLE_ERROR:', error.stack); quit(); }); } // NEW: exercise recovery with real files and the production renderer.
        else if (mode === 'single-window') { authenticateDocumentFixture(win).then(() => verifySingleWindow(win)).then(quit).catch(error => { console.error('LIFECYCLE_ERROR:', error.stack); quitFixture(1); }); }
        else if (mode === 'roster-reset') { authenticateDocumentFixture(win).then(() => verifyRosterReset(win)).then(() => quitFixture()).catch(error => { console.error('LIFECYCLE_ERROR:', error.stack || error); quitFixture(1); }); } // NEW: the existing disposable-fixture quit handler answers coordinator handoff dialogs after real managed projects were created.
        else if (mode === 'invite-file') { authenticateDocumentFixture(win).then(() => verifyInvitationFile(win)).then(quit).catch(error => { console.error('LIFECYCLE_ERROR:', error.stack); quit(); }); } // NEW
        else if (mode !== 'hold' && !quitTimer) quitTimer = setTimeout(quit, mode === 'timeout' ? 30 : 0); // CHANGE: schedule Close/Quit only after the production close handshake is installed.
    }; // CHANGE
    const receive = event => { if (!win.isDestroyed() && event.sender.id === contentsId && event.senderFrame === contents.mainFrame) { appReady = true; finish(); } }; // CHANGE
    const didLoad = () => { loaded = true; finish(); }; // CHANGE
    const closed = () => { console.error('LIFECYCLE_ERROR: window closed before readiness:', contentsId); cleanup(); }; // CHANGE
    readinessCleanups.add(cleanup); ipcMain.on('app-load-finished', receive); contents.on('did-finish-load', didLoad); win.once('closed', closed); // CHANGE
} // CHANGE
/** Document workflows authenticate through real IPC before awaiting the gated editor callback. */ // CHANGE
async function authenticateDocumentFixture(win) { // CHANGE
    if (mode === 'development-file') {
        await win.webContents.executeJavaScript(`(async () => {
            if (!await trellisIdentity.getSession()) {
                const { identities } = await trellisIdentity.list();
                await trellisIdentity.unlock({ identityId: identities[0].id, password: 'isolated-lifecycle-test-password' });
            }
        })()`);
    }
    await win.webContents.executeJavaScript(`(async()=>{Draw.loadPlugin(ui=>{window.lifecycleFixtureUi=ui;});if(!await trellisIdentity.getSession()){const catalog=await trellisGardenLibrary.cities();const created=await trellisIdentity.create({homeCityId:catalog.cities[0].cityId,username:'Lifecycle Test',password:'isolated-lifecycle-test-password',keepLoggedIn:true,license:{version:'3',termsVersion: '3', declaration: 'ordinary',oathCompletedAt:new Date().toISOString(),name:'Lifecycle Test',signature:'Lifecycle Test',email:'lifecycle@example.test'}});await trellisIdentity.saveProfile({...created.session,profile:{displayName:'Lifecycle Test'}});}})()`); // CHANGE: create a complete synthetic profile before testing document readiness.
    const run = code => win.webContents.executeJavaScript(code);
    const deadline = Date.now() + 30000;
    async function until(code, label) {
        while (!await run(code)) {
            if (Date.now() > deadline) throw Error('Lifecycle authentication timed out at ' + label);
            await new Promise(resolve => setTimeout(resolve, 25));
        }
    }
    await require('./identity-onboarding.cjs').resumeIdentity(run, until, 'lifecycleFixtureUi');
    await until('!lifecycleFixtureUi.openingFile', 'initial file');
    if (mode === 'development-file') {
        const expected = path.join(profile, 'documents', 'Dev.drawio');
        await until('lifecycleFixtureUi.getCurrentFile()?.fileObject?.path === ' + JSON.stringify(expected) + ' && !lifecycleFixtureUi.__trellisGardenOpening', 'requested development file');
    }
} // CHANGE

/** A local garden exercises renderer save/discard without a remote coordinator. */
async function editDevelopmentGarden(win) {
    const filename = path.join(profile, 'documents', 'Dev.drawio');
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: filename });
    const edited = await win.webContents.executeJavaScript(`(async () => {
        const ui = lifecycleFixtureUi;
        while (ui.__trellisCheckingDrafts || !ui.dialog?.container.querySelector('.trellis-splash-root')) {
            await new Promise(resolve => setTimeout(resolve, 25));
        }
        ui.hideDialog();
        const xml = '<mxfile><diagram id="dev"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
        const file = new LocalFile(ui, xml, 'Dev.drawio');
        file.__trellisDisableDrafts = true;
        file.isAutosave = () => false;
        await ui.fileLoaded(file);
        ui.editor.graph.insertVertex(null, 'start-test-cell', 'Development edit', 30, 30, 120, 40);
        file.setModified(true);
        return file.isModified();
    })()`);
    if (!edited) throw Error('Expected a modified garden');
    process.send('fixture:edited');
}

/** Library persistence establishes saved one-admin rosters before observing native disposal. */ // NEW
async function verifyRosterReset(win) { // NEW
    const assert = require('node:assert/strict'); // NEW
    /** Bound fixture operations so an unanswered navigation prompt reports its actual state. */ // NEW
    async function run(code) { // NEW
        let timer; // NEW
        try { return await Promise.race([win.webContents.executeJavaScript(code, true), new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Roster fixture operation did not settle: ' + code.slice(0, 180))), 12000); })]); } // NEW
        finally { clearTimeout(timer); } // NEW
    } // NEW
    const { inspectDiagram } = await import('../../src/main/trellis-share-protocol.js'); // NEW
    const { permissionSnapshot } = await import('../../src/main/trellis-permission-policy.js'); // NEW
    const requests = [], rejected = []; let recording = false; // NEW
    const observeRequest = (event, args) => { // NEW
        if (recording && event.sender.id === win.webContents.id && args.action === 'trellisShare' && (['claim', 'save'].includes(args.payload?.kind) || args.payload?.kind === 'publish' && args.payload.pending?.length)) requests.push({ method: args.method, kind: args.payload.kind }); // NEW
    }; // NEW
    const observeConsole = event => { if (event.message.includes('[TrellisUsers] rejected edit')) rejected.push(event.message); }; // NEW
    ipcMain.on('rendererReq', observeRequest); win.webContents.on('console-message', observeConsole); // NEW
    try { // NEW
        async function until(code, label) { // NEW
            const deadline = Date.now() + 15000; // NEW
            while (!await run(code)) { // NEW
                if (Date.now() >= deadline) throw new Error('Roster reset timed out: ' + label + '\n' + await run('JSON.stringify({errors:resetErrors,current:!!resetUi.getCurrentFile(),opening:!!resetUi.openingFile,dialogOpen:!!resetUi.dialog})')); // CHANGE: readiness diagnostics exclude document and dialog contents.
                await new Promise(resolve => setTimeout(resolve, 25)); // NEW
            } // NEW
        } // NEW
        await run(`window.resetUi=lifecycleFixtureUi;window.resetErrors=[];window.__TRELLIS_USERS_DEBUG__=true;resetUi.handleError=error=>resetErrors.push(error.message);void 0;`); // NEW
        await run(`(() => { // NEW: retain bounded structural evidence for unexpected post-opening dirty transitions.
            window.resetDirtyDiagnostics=[];window.resetChangeDiagnostics=[];let generation=0; // NEW
            const loaded=resetUi.fileLoaded;resetUi.fileLoaded=function(file){this.__resetDiagnosticGeneration=++generation;if(file)file.__resetDiagnosticGeneration=generation;return loaded.apply(this,arguments);}; // NEW
            for(const method of ['setModified','fileChanged']){const original=DrawioFile.prototype[method];DrawioFile.prototype[method]=function(value){ // NEW
                if(this.__resetDiagnosticGeneration&&!this.isModified()&&(method==='fileChanged'||value===true)){ // NEW
                    resetDirtyDiagnostics.push({method,generation:this.__resetDiagnosticGeneration,currentGeneration:resetUi.__resetDiagnosticGeneration,current:this===resetUi.getCurrentFile(),opening:!!resetUi.openingFile,resetDepth:resetUi.__trellisDocumentResetDepth||0,stack:new Error().stack.split('\\n').slice(0,9).join('\\n')});if(resetDirtyDiagnostics.length>24)resetDirtyDiagnostics.shift(); // NEW
                }return original.apply(this,arguments); // NEW
            };} // NEW
            resetUi.editor.graph.model.addListener(mxEvent.CHANGE,(_sender,event)=>{const edit=event.getProperty('edit');if(!edit?.changes?.length)return; // NEW
                const changes=edit.changes.slice(0,8).map(change=>{const cell=change.cell||change.child,attributes=node=>Object.fromEntries(Array.from(node?.attributes||[]).map(a=>[a.name,a.value])),before=attributes(change.previous),after=attributes(cell?.value);return {type:change.constructor.name,id:cell?.id,fields:change instanceof mxValueChange?Array.from(new Set([...Object.keys(before),...Object.keys(after)])).filter(name=>before[name]!==after[name]):change.attribute?[change.attribute]:[],kind:resetUi.editor.graph.__trellisEditContext?.kindOf(change)};}); // NEW
                resetChangeDiagnostics.push({generation:resetUi.__resetDiagnosticGeneration,opening:!!resetUi.openingFile,resetDepth:resetUi.__trellisDocumentResetDepth||0,internal:!!resetUi.editor.graph.__trellisUsersInternalChange,changes});if(resetChangeDiagnostics.length>24)resetChangeDiagnostics.shift(); // NEW
            }); // NEW
        })()`); // NEW
        await until('!resetUi.__trellisCheckingDrafts && !!Trellis?.users && !!Trellis?.sharing', 'production tools'); // NEW
        const created = [], projects = []; // CHANGE: persist both inputs before opening starts background migration and collaboration work.
        for (const name of ['Reset garden A', 'Reset garden B']) { // NEW
            console.log('LIFECYCLE_ROSTER_STAGE: creating ' + name); // NEW
            const filename = await run(`(async()=>{resetUi.hideDialog();const created=await trellisGardenLibrary.create({name:${JSON.stringify(name)}});return created.path;})()`); // CHANGE
            created.push({ name, filename }); // NEW
        } // NEW
        for (const { name, filename } of created) { // NEW
            console.log('LIFECYCLE_ROSTER_STAGE: opening ' + name); // NEW
            assert.equal(await run('TrellisGardenHome.openPath(resetUi,' + JSON.stringify(filename) + ')'), true); // CHANGE: isolate lifecycle verification from the separate initial-Settings wizard.
            await run(`(async()=>{ // NEW: complete the observed one-time license metadata initialization before measuring existing-project lifecycle behavior.
                const file=resetUi.getCurrentFile(),generation=resetUi.__resetDiagnosticGeneration; // NEW
                await Trellis.users.whenLoginRestored();await Trellis.sharing.whenDocumentReady();await TrellisProjectLicense.migrate(resetUi);await Trellis.sharing.settleObjectEdits({release:true}); // NEW: await actual migration and accepted save hooks, never clear a dirty flag or sleep until it disappears.
                if(resetUi.getCurrentFile()!==file||resetUi.__resetDiagnosticGeneration!==generation)throw Error('Fixture document changed during preparation'); // NEW
                if(TrellisProjectLicense.read(resetUi)?.version!==2||resetUi.__trellisCommercialModeError)throw Error(resetUi.__trellisCommercialModeError||'Fixture license initialization was not persisted'); // NEW
                return true; // NEW
            })()`); // NEW
            const xml = fs.readFileSync(filename, 'utf8'), persisted = permissionSnapshot(inspectDiagram(xml)), store = persisted.store; // CHANGE
            const licenses = Object.values(persisted.cells).filter(cell => cell.attributes.trellis_project_license_json); // NEW
            assert.equal(licenses.length, 1); assert.equal(JSON.parse(licenses[0].attributes.trellis_project_license_json).version, 2, 'the baseline must contain the accepted initialization on disk'); // NEW
            assert.equal(await run('resetUi.getCurrentFile().isModified()'), false, 'library creation must persist the one-admin project before lifecycle checks'); // NEW
            assert.equal(store.users.length, 1); assert.equal(store.users[0].admin, true); assert.equal(store.users[0].disabled, false); // NEW
            projects.push({ filename, xml, store }); // NEW
        } // NEW
        assert.notEqual(projects[0].store.users[0].id, projects[1].store.users[0].id); // NEW
        const preparation = await run('({dirty:resetDirtyDiagnostics.slice(),changes:resetChangeDiagnostics.slice()})'); // NEW
        const initializationFields = new Set(['trellis_project_license_json', 'lastEditedByUserId', 'trellis_actor_name', 'trellis_actor_role']); // NEW
        assert.ok(preparation.changes.filter(entry => !entry.opening && !entry.resetDepth).every(entry => entry.changes.every(change => change.id === '1' && ['mxValueChange', 'TrellisUsersValueChange'].includes(change.type) && change.fields.every(field => initializationFields.has(field)))), JSON.stringify(preparation)); // NEW: setup may save only the traced initialization and its attribution.
        await run(`window.resetObservations=[];resetUi.editor.graph.model.addListener(mxEvent.CHANGE,(_sender,event)=>{if(resetUi.__trellisDocumentResetDepth>0){const edit=event.getProperty('edit');resetObservations.push({changes:edit.changes.length,root:edit.changes[0] instanceof mxRootChange,rejected:!!edit.__trellisUsersRejected,staged:!!edit.__trellisMembershipStaged,pending:Trellis.sharing.permissionChanges().length});}});void 0;`); // NEW
        recording = true; // NEW
        /** Home must dispose the actual old model, rather than merely dismiss its warning. */ // NEW
        async function closeToHome() { // NEW
            await run('window.resetOldRoot=resetUi.editor.graph.model.getRoot();resetUi.showSplash(true).then(()=>true)'); // NEW
            const state = await run(`({closed:resetUi.getCurrentFile()===null,empty:!resetUi.editor.graph.getDefaultParent().getAttribute('trellis_users_json'),rootReplaced:resetUi.editor.graph.model.getRoot()!==resetOldRoot,undo:resetUi.editor.undoManager.history.length,depth:resetUi.__trellisDocumentResetDepth||0,pending:Trellis.sharing.permissionChanges().length})`); // NEW
            assert.deepEqual(state, { closed: true, empty: true, rootReplaced: true, undo: 0, depth: 0, pending: 0 }); // NEW
            assert.equal(await run(`!!document.querySelector('.trellis-splash-root')`), true); // NEW
            if (process.platform !== 'darwin') assert.equal(win.isMenuBarVisible(), false, 'Home must have no native menu bar');
        } // NEW
        for (let cycle = 0; cycle < 2; cycle++) { // NEW
            console.log('LIFECYCLE_ROSTER_STAGE: close/reopen ' + (cycle + 1)); await closeToHome(); // NEW
            assert.equal(await run('TrellisGardenHome.openPath(resetUi,' + JSON.stringify(projects[0].filename) + ')'), true); // NEW
            assert.equal(await run('Trellis.users.getCurrentUser()?.id'), projects[0].store.users[0].id); // NEW
            assert.equal(await run('resetUi.editor.undoManager.history.length'), 0); // NEW
        } // NEW
        assert.equal(await run('TrellisGardenHome.openPath(resetUi,' + JSON.stringify(projects[1].filename) + ')'), true); // NEW
        assert.equal(await run('Trellis.users.getCurrentUser()?.id'), projects[1].store.users[0].id); await closeToHome(); // NEW
        const observations = await run('resetObservations'); assert.equal(observations.length, 9); // NEW
        assert.ok(observations.every(item => item.root && item.changes === 1 && !item.rejected && !item.staged && item.pending === 0), JSON.stringify(observations)); // NEW
        assert.equal(await run(`!!document.querySelector('.trellis-users-rejected-edit-popover,[data-trellis-membership-preview]')`), false); // NEW
        assert.deepEqual(await run('resetErrors'), []); assert.deepEqual(rejected, []); assert.deepEqual(requests, []); // NEW
        for (const project of projects) assert.equal(fs.readFileSync(project.filename, 'utf8'), project.xml, 'lifecycle resets must not save or rewrite the roster'); // NEW
        console.log('LIFECYCLE_ROSTER_RESET: ' + JSON.stringify({ cycles: 2, switchedProjects: true, guardedClears: observations.length, rejected: rejected.length, authoredRequests: requests.length })); // NEW
        const diagnostic = { preparation, ...await run('({dirty:resetDirtyDiagnostics,changes:resetChangeDiagnostics})') }, filename = path.resolve(__dirname, '../../.test-artifacts/document-reset-native', path.basename(profile) + '.json'); // CHANGE
        fs.mkdirSync(path.dirname(filename), { recursive: true }); fs.writeFileSync(filename, JSON.stringify(diagnostic, null, 2)); console.log('LIFECYCLE_ROSTER_DIAGNOSTIC: ' + filename); // NEW
    } catch (error) { // NEW
        console.error('LIFECYCLE_ROSTER_STATE:', await Promise.race([win.webContents.executeJavaScript(`JSON.stringify({errors:window.resetErrors,modified:window.resetUi?.getCurrentFile()?.isModified(),saving:window.resetUi?.getCurrentFile()?.savingFile,fileGeneration:window.resetUi?.getCurrentFile()?.__resetDiagnosticGeneration,dialogOpen:!!window.resetUi?.dialog,dirty:window.resetDirtyDiagnostics,changes:window.resetChangeDiagnostics})`).catch(() => 'renderer unavailable'), new Promise(resolve => setTimeout(() => resolve('renderer state timed out'), 1000))])); throw error; // CHANGE: structural dirty-state diagnostics cannot extend the existing native deadline or expose document values.
    } finally { ipcMain.removeListener('rendererReq', observeRequest); win.webContents.removeListener('console-message', observeConsole); } // NEW
} // NEW

/** Opening a document with a retained draft must still offer the existing recovery dialog. */ // NEW
async function verifyDraftRecovery(win) { // NEW
    const filename = path.join(profile, 'documents', 'Retained.drawio'), draftPath = path.join(profile, 'documents', '.$Retained.drawio.dtmp'); // NEW
    const saved = '<mxfile><diagram id="saved"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'; // NEW
    const retained = saved.replace('id="saved"', 'id="retained"'); // NEW
    fs.writeFileSync(filename, saved); fs.writeFileSync(draftPath, retained); // NEW: both paths are inside the validated, test-owned temporary profile.
    const result = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => Draw.loadPlugin(ui => { // NEW
        ui.hideDialog(); const OriginalDraftDialog = window.DraftDialog; // NEW
        window.DraftDialog = function(...args) { // NEW
            window.DraftDialog = OriginalDraftDialog; const dialog = new OriginalDraftDialog(...args), init = dialog.init; // NEW
            dialog.init = function() { init.apply(this, arguments); resolve({ data: args[2], visible: document.body.contains(dialog.container) }); }; return dialog; // NEW
        }; // NEW
        ui.readGraphFile(() => {}, reject, ${JSON.stringify(filename)}); // NEW
    }))`); // NEW
    if (!result.visible || result.data !== retained || fs.readFileSync(draftPath, 'utf8') !== retained) throw new Error('Retained draft recovery prompt was not preserved.'); // NEW
    await win.webContents.executeJavaScript('new Promise(resolve => Draw.loadPlugin(ui => { ui.hideDialog(); resolve(); }))'); // NEW
    console.log('LIFECYCLE_DRAFT_RECOVERY: offered'); // NEW
} // NEW
/** Native opening, legacy New IPC, and actual renderer decisions all reuse the production editor. */ // NEW
async function verifySingleWindow(win) { // NEW
    const assert = require('node:assert/strict'), first = path.join(profile, 'documents', 'First.drawio'), next = path.join(profile, 'documents', 'Next.drawio'); // NEW
    for (const [filename, id] of [[first, 'first'], [next, 'next']]) fs.writeFileSync(filename, '<mxfile><diagram id="' + id + '"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // NEW
    const run = code => win.webContents.executeJavaScript(code); // NEW
    async function until(code) { // NEW
        const deadline = Date.now() + 10000; while (Date.now() < deadline) { if (await run(code)) return; await new Promise(resolve => setTimeout(resolve, 25)); } throw new Error('Single-window check timed out: ' + code + '\n' + await run('JSON.stringify({ path: singleUi.getCurrentFile()?.fileObject?.path, modified: singleUi.getCurrentFile()?.isModified(), cleanTransitions: window.singleCleanTransitions, dialog: singleUi.dialog?.container?.textContent?.slice(0,1200), spinner: singleUi.spinner?.active, errors: singleErrors, prompts: window.singlePromptDetails, action: singleUi.actions.get("new").funct.toString().slice(0,600), busy: document.querySelector(".trellis-editor-open-notice")?.textContent })')); // CHANGE
    } // NEW
    await run('new Promise(resolve => Draw.loadPlugin(ui => { window.singleUi = ui; window.singlePrompts = 0; window.singleErrors = []; ui.handleError = error => singleErrors.push(error.message); resolve(); }))'); // NEW
    await until('!singleUi.__trellisCheckingDrafts && !!singleUi.dialog?.container?.querySelector(".trellis-splash-root")');
    if (process.platform !== 'darwin') assert.equal(win.isMenuBarVisible(), false, 'Splash must have no native menu bar');
    await run('singleUi.hideDialog()');
    assert.equal(await run('TrellisGardenHome.openPath(singleUi, ' + JSON.stringify(first) + ')'), true); // NEW
    // Opening a local file can schedule a metadata save after classification.
    // Wait for the same initialization as the roster fixture before exercising New.
    await run(`(async () => {
        await Trellis.users.whenLoginRestored();
        await Trellis.sharing.whenDocumentReady();
        await TrellisProjectLicense.migrate(singleUi);
        await Trellis.sharing.settleObjectEdits({ release: true });
    })()`);
    app.emit('second-instance', {}, [], profile, { args: [] }); app.emit('activate'); // NEW
    assert.equal(windows.length, 1); assert.equal(await run('singleUi.getCurrentFile().fileObject.path'), first); // NEW
    // Test readiness and invoke New in the same renderer turn so a transient
    // dialog or background save can't take the editor between those steps.
    await until(`(() => {
        const file = singleUi.getCurrentFile();
        if (singleUi.dialog || singleUi.spinner?.active || file.savingFile || file.__trellisCollaborativeSaving ||
            singleUi.__trellisCheckingDrafts || singleUi.__trellisGardenOpening || singleUi.__trellisGardenHome.homeTransition ||
            !singleUi.menubarContainer.offsetHeight || !singleUi.toolbarContainer.offsetHeight) return false;
        const setModified = file.setModified; window.singleCleanTransitions = [];
        singleUi.editor.setAutosave(false); file.clearAutosave(); file.isAutosave = () => false; // CHANGE: this navigation fixture needs a stable unsaved edit.
        file.setModified = function(value) { if (!value && this.isModified() && singleCleanTransitions.length < 5) singleCleanTransitions.push(new Error().stack); return setModified.apply(this, arguments); }; // CHANGE
        file.setModified(true); window.singlePromptDetails = []; // CHANGE
        singleUi.confirm = (text, cancel) => { singlePrompts++; singlePromptDetails.push({ text, stack: new Error().stack }); cancel(); }; // CHANGE
        singleUi.actions.get('new').funct();
        return true;
    })()`); // CHANGE
    const projectsReady = '!!singleUi.__trellisGardenHome.projectsRoot?.isConnected && !singleUi.__trellisGardenHome.homeTransition'; // CHANGE: mounting the picker does not finish its asynchronous Home transition.
    await until(projectsReady); assert.deepEqual(await run('singlePromptDetails'), []); assert.equal(windows.length, 1); // CHANGE
    await run('singleUi.hideDialog(); electron.sendMessage("newfile", { width: 1600 })'); await until(projectsReady); // CHANGE
    assert.equal(windows.length, 1); await run('singleUi.hideDialog()'); // NEW
    await until('!singleUi.dialog && !singleUi.spinner?.active && !singleUi.getCurrentFile().savingFile'); // CHANGE: exercise discard after the previous navigation is idle.
    await run('void singleUi.editor.graph.insertVertex(singleUi.editor.graph.getDefaultParent(), null, "Unsaved native navigation edit", 20, 20, 160, 30)'); // CHANGE: use authored content for the discard test so a baseline refresh cannot clear a synthetic dirty flag.
    await until('singleUi.getCurrentFile().isModified()'); // CHANGE
    app.emit('open-file', { preventDefault() {} }, first); // NEW
    app.emit('open-file', { preventDefault() {} }, next); await until('singlePrompts === 1 && !singleUi.__trellisGardenOpening'); // NEW
    assert.equal(await run('singleUi.getCurrentFile().fileObject.path'), first); // NEW
    assert.equal(await run('singleUi.getCurrentFile().isModified()'), true, 'Canceling a native open keeps the current file dirty.'); // CHANGE
    await run('void (singleUi.confirm = (_text, _cancel, discard) => { singlePrompts++; discard(); })'); // NEW: native script evaluation must not try to clone a function result.
    app.emit('open-file', { preventDefault() {} }, next); await until('singleUi.getCurrentFile().fileObject.path === ' + JSON.stringify(next) + ' && !singleUi.__trellisGardenOpening'); // NEW
    assert.equal(await run('singlePrompts'), 2); assert.equal(windows.length, 1); // NEW
    await run('singleUi.getCurrentFile().savingFile = true'); app.emit('open-file', { preventDefault() {} }, first); await until('!!document.querySelector(".trellis-editor-open-notice")'); // NEW
    await run('singleUi.getCurrentFile().savingFile = false'); assert.equal(await run('singleUi.getCurrentFile().fileObject.path'), next); // NEW
    app.emit('open-file', { preventDefault() {} }, path.join(profile, 'documents', 'Missing.drawio')); await until('singleErrors.length === 1'); // NEW
    assert.equal(await run('singleUi.getCurrentFile().fileObject.path'), next); assert.equal(windows.length, 1); // NEW
    await run('singleUi.fileLoaded(null,true).then(()=>true)'); console.log('LIFECYCLE_SINGLE_WINDOW: passed'); // CHANGE: retire the asserted disposable document before testing normal application Quit.
} // NEW
/** Drive both the initial command line and the running instance's native file handoff in a disposable editor. */ // NEW
async function verifyInvitationFile(win) { // NEW
    const assert = require('node:assert/strict'); // NEW
    const switches = ['no-sandbox', 'disable-setuid-sandbox', 'single-process', 'no-zygote']; // NEW: inherited disabling switches must fail this acceptance test.
    for (const name of switches) assert.equal(app.commandLine.hasSwitch(name), false, 'Sandbox-disabling switch: ' + name); // NEW
    const preferences = win.webContents.getLastWebPreferences(); // NEW
    assert.equal(preferences.sandbox, true); assert.equal(preferences.contextIsolation, true); assert.equal(preferences.nodeIntegration, false); // NEW
    const evidence = { platform: process.platform, rendererPid: win.webContents.getOSProcessId(), sandbox: preferences.sandbox, contextIsolation: preferences.contextIsolation, nodeIntegration: preferences.nodeIntegration }; // NEW
    if (process.platform === 'linux') { // NEW
        const status = fs.readFileSync('/proc/' + evidence.rendererPid + '/status', 'utf8'); // NEW: inspect the actual production renderer's kernel state.
        evidence.seccomp = Number(status.match(/^Seccomp:\s*(\d+)/m)?.[1]); // NEW
        evidence.noNewPrivileges = Number(status.match(/^NoNewPrivs:\s*(\d+)/m)?.[1]); // NEW
        console.log('LIFECYCLE_SANDBOX_STATUS: ' + JSON.stringify(evidence)); // NEW: preserve failed as well as successful sandbox diagnostics.
        assert.equal(evidence.seccomp, 2, 'Production renderer must have active seccomp filtering'); // NEW
    } // NEW
    console.log('LIFECYCLE_SANDBOX: ' + JSON.stringify(evidence)); // NEW
    const run = code => win.webContents.executeJavaScript(code); // NEW
    async function until(code) { // NEW
        const deadline = Date.now() + 12000; // NEW
        while (Date.now() < deadline) { if (await run(code)) return; await new Promise(resolve => setTimeout(resolve, 25)); } // NEW
        throw new Error('Invitation check timed out: ' + code + '\n' + await run('inviteUi.dialog?.container?.textContent?.slice(0, 800)')); // NEW
    } // NEW
    const previewed = name => `document.querySelector('.trellis-join-guide')?.textContent.includes(${JSON.stringify(name)})`; // NEW
    await run('new Promise(resolve => Draw.loadPlugin(ui => { window.inviteUi = ui; resolve(); }))'); // NEW
    await until(previewed('Cold garden')); // NEW
    assert.equal(await run('inviteUi.getCurrentFile() == null'), true); // NEW
    assert.equal(await run(`[...document.querySelectorAll('.trellis-join-guide button')].find(button => button.textContent === 'Request to join').disabled`), false); // CHANGE: authenticated onboarding enables the explicit join action without submitting it.
    const diagram = path.join(profile, 'documents', 'Open garden.drawio'); // NEW
    fs.writeFileSync(diagram, '<mxfile><diagram id="garden"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // NEW
    await run('inviteUi.hideDialog(); void 0;'); // NEW
    assert.equal(await run('TrellisGardenHome.openPath(inviteUi,' + JSON.stringify(diagram) + ')'), true); // NEW
    await run(`window.openedDiagram = inviteUi.getCurrentFile(); const modal = document.createElement('div'); modal.id = 'held-invitation-modal'; inviteUi.showDialog(modal, 300, 100, true, true); void 0;`); // NEW
    app.emit('second-instance', {}, [], profile, { args: ['Warm garden.trellis-invite'] }); // NEW
    await until('inviteUi.__trellisGardenHome.nativeInvitations?.length === 1'); // NEW
    assert.equal(await run(`!!inviteUi.dialog.container.querySelector('#held-invitation-modal')`), true); // NEW
    await run('inviteUi.hideDialog(); void 0;'); // NEW
    await until(previewed('Warm garden')); // NEW
    assert.equal(await run('inviteUi.getCurrentFile() === openedDiagram'), true); assert.equal(windows.length, 1); // NEW
    await run('inviteUi.hideDialog(); inviteUi.fileLoaded(null, true).then(() => true)'); // NEW: retire the disposable diagram before testing application shutdown.
    console.log('LIFECYCLE_INVITATION_FILE: passed'); // NEW
} // NEW
app.on('browser-window-created', (_event, win) => { // CHANGE
    if (process.platform !== 'darwin' && Menu.getApplicationMenu() !== null) {
        console.error('LIFECYCLE_ERROR: native menu must be removed before window creation');
    }
    windows.push(win); win.hide(); win.webContents.setBackgroundThrottling(false); // CHANGE: hidden test windows must finish startup without background scheduling delays.
    win.webContents.on('render-process-gone', (_event, details) => console.error('LIFECYCLE_ERROR: renderer', details.reason)); // NEW
    watchWindowReadiness(win); // CHANGE
}); // NEW
const control = setInterval(() => { if (fs.existsSync(path.join(profile, String(process.pid) + '.quit'))) quit(); }, 100); // CHANGE: Windows GUI Electron does not provide reliable piped stdin.
app.whenReady().then(() => { // CHANGE: configure only the isolated session before production starts creating windows.
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true })); // CHANGE: external fonts and scripts cannot delay lifecycle readiness.
    return import(pathToFileURL(path.join(__dirname, '../../src/main/electron.js'))); // CHANGE
}).catch(error => { console.error(error); quitFixture(1); }); // CHANGE
