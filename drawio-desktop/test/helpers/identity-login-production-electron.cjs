if (process.env.TRELLIS_PHASE5_HIDDEN === '1') require('./phase5-hidden-windows.cjs'); // NEW: install after Electron initialization, before importing the production entry.
require('../../src/main/trellis-asset-scheme.cjs'); // NEW: production protocol privileges must precede app readiness.
/** Real main/preload/Home persistence checks; all files and credentials belong to an isolated test profile. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, dialog, session } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'); // NEW
const profile = path.resolve(process.env.TRELLIS_LOGIN_TEST_PROFILE || ''); // NEW
const phase = process.env.TRELLIS_LOGIN_TEST_PHASE; // NEW
if (path.dirname(profile) !== os.tmpdir() || !path.basename(profile).startsWith('trellis-identity-login-electron-') || !['create', 'restore', 'logged-out'].includes(phase)) throw new Error('Use only the isolated login test profile and a supported test phase.'); // NEW
const output = path.join(project, '.test-artifacts', 'identity-login', path.basename(profile)); // NEW
fs.mkdirSync(output, { recursive: true }); // NEW
for (const name of ['app-data/draw.io', 'documents', 'session']) fs.mkdirSync(path.join(profile, name), { recursive: true }); // CHANGE
app.setPath('appData', path.join(profile, 'app-data')); app.setPath('userData', path.join(profile, 'app-data', 'draw.io')); app.setPath('documents', path.join(profile, 'documents')); app.setPath('sessionData', path.join(profile, 'session')); // CHANGE: initialize every process against the same explicit disposable profile before creating a session.
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
let window, stage = 'starting'; // NEW
app.on('browser-window-created', (_event, created) => { if (!window || window.isDestroyed()) window = created; created.hide(); created.webContents.setBackgroundThrottling(false); created.webContents.on('did-fail-load', (_event, code, message) => console.error('Login test load failed:', code, message)); created.webContents.on('console-message', event => { if (event.level === 'error') console.error('Login test renderer:', event.message); }); }); // CHANGE: transient reference-loading windows must not replace the editor under test.
process.on('unhandledRejection', error => { console.error('Login test unhandled error:', error); app.exit(1); }); // NEW: expose asynchronous bootstrap failures instead of hanging on renderer readiness.
const timeout = setTimeout(() => { console.error('Identity login production smoke timed out: ' + phase + ' / ' + stage + ' / ' + window?.webContents.getURL()); app.exit(1); }, 120000); // NEW
app.once('will-quit', () => clearTimeout(timeout)); // NEW: keep the failure bound active until native shutdown actually finishes.
app.on('before-quit', () => { if (stage !== 'shutdown') console.error('Unexpected test quit during:', stage); }); // NEW
/** Bound polling to the readiness condition; no arbitrary startup delay is needed. */ // NEW
async function until(expression, label, milliseconds = 90000) { // CHANGE
    stage = label; // NEW
    fs.writeFileSync(path.join(output, 'stage.json'), JSON.stringify({ phase, stage })); // NEW: retain bounded diagnostics without document content or credentials.
    const deadline = Date.now() + milliseconds; // CHANGE
    while (Date.now() < deadline) { // NEW
        const result = window && await window.webContents.executeJavaScript(expression).catch(() => false); // NEW
        if (result) return result; // NEW
        await new Promise(resolve => setTimeout(resolve, 200)); // NEW
    } // NEW
    console.error('Login UI state:', await window.webContents.executeJavaScript("({gate:document.querySelector('.trellis-identity-gate')?.textContent,gateVersion:loginTestUi.__trellisIdentityGate?.version,busy:loginTestUi.__trellisIdentityGate?.busy,session:loginTestUi.__trellisIdentityGate?.session,mode:loginTestUi.__trellisGardenHome.mode,currentFile:!!loginTestUi.getCurrentFile(),opening:document.querySelector('.trellis-garden-loading')?.textContent,openingError:window.loginSampleError,sharing:window.Trellis?.sharing?.getInfo?.(),dialogTypes:loginTestUi.dialogs?.map(dialog=>dialog.container?.firstChild?.className)})")); // CHANGE
    throw new Error('Timed out waiting for ' + label); // NEW
} // NEW
async function run() { // CHANGE
    stage = 'Electron ready'; await app.whenReady(); // NEW
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true })); // NEW
    stage = 'main import'; await import(pathToFileURL(path.join(project, 'src/main/electron.js'))); // CHANGE
    await until('!!window.Draw?.loadPlugin && !!window.TrellisIdentityGate && !!window.trellisIdentity', 'Home and preload'); // CHANGE
    await window.webContents.executeJavaScript('new Promise(resolve => Draw.loadPlugin(ui => { window.loginTestUi = ui; resolve(); }));'); // CHANGE
    const remembered = path.join(app.getPath('userData'), 'trellis-identities', 'remembered-session.json'), gardenPath = path.join(profile, 'documents', 'Logout test.drawio'); // CHANGE
    const gate = 'document.querySelector(".trellis-identity-gate")'; // CHANGE
    async function capture(name, narrow = false) { // CHANGE
        window.setContentSize(narrow ? 480 : 1440, narrow ? 820 : 1000); // CHANGE
        await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'); // CHANGE
        await window.webContents.capturePage(); fs.writeFileSync(path.join(output, name + '.png'), (await window.webContents.capturePage()).toPNG()); fs.writeFileSync(path.join(output, name + '.html'), await window.webContents.executeJavaScript('document.documentElement.outerHTML')); // CHANGE: retain actual DOM and force the latest hidden-window paint for visual QA.
        const metrics = await window.webContents.executeJavaScript('({width:innerWidth,overflow:document.querySelector(".trellis-identity-gate-panel")?.scrollWidth > document.querySelector(".trellis-identity-gate-panel")?.clientWidth+1})'); // CHANGE
        assert.equal(metrics.overflow, false, name + ' must not overflow horizontally'); // CHANGE
    } // CHANGE
    async function openSample() { // CHANGE
        await until('!loginTestUi.spinner?.active&&!loginTestUi.__trellisCheckingDrafts&&!window.__trellisClosing&&!loginTestUi.__trellisGardenOpening', 'startup discovery settled'); // NEW: a visible Home can precede completion of its existing asynchronous startup discovery.
        stage = 'opening sample garden'; fs.writeFileSync(path.join(output, 'stage.json'), JSON.stringify({ phase, stage })); // NEW
        await window.webContents.executeJavaScript('void(window.loginSampleOpen=TrellisGardenHome.openRequested(loginTestUi,{path:' + JSON.stringify(gardenPath) + '}).catch(error=>{window.loginSampleError=error.message}));'); // CHANGE
        await until('loginTestUi.getCurrentFile()?.fileObject?.path===' + JSON.stringify(gardenPath) + '&&!loginTestUi.__trellisOpenOperation', 'sample garden opened', 30000); // CHANGE
        await window.webContents.executeJavaScript('void(loginTestUi.getCurrentFile().isAutosave=()=>false)'); await until('!loginTestUi.getCurrentFile().savingFile&&!loginTestUi.getCurrentFile().__trellisLocalSavePending', 'sample save idle'); // NEW: isolate the explicit logout choice from automatic saving of this fixture.
    } // CHANGE
    if (phase === 'create') { // CHANGE
        await until(gate + '?.textContent.includes("Create identity")', 'mandatory startup gate'); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('!!loginTestUi.getCurrentFile()||!!document.querySelector(".trellis-projects-root")'), false); // CHANGE
        assert.match(await window.webContents.executeJavaScript('trellisGardenLibrary.listLocal().then(()=>"unexpected access",error=>error.message)'), /Log in/); // CHANGE
        await capture('login-empty'); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Connect existing identity").click()'); await capture('connect-identity'); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Back to log in").click()'); // CHANGE
        await until(gate + '?.textContent.includes("Create identity")', 'onboarding alternatives'); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Create identity").click()'); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('!!document.querySelector(".trellis-identity-gate input[type=password]")'), false); // CHANGE
        await window.webContents.executeJavaScript('(()=>{const root=document.querySelector(".trellis-identity-gate");[...root.querySelectorAll("button")].find(b=>b.textContent==="Continue to License").click();[...root.querySelectorAll("button")].find(b=>b.textContent.includes("Personal / Noncommercial")).click();const narration=window.TrellisNarration;window.TrellisNarration={stop:narration.stop,play:options=>options.onEnd()};[...root.querySelectorAll("button")].find(b=>b.textContent==="Play Oath Aloud").click();window.TrellisNarration=narration;const fields=root.querySelectorAll("input");for(const [i,value] of [[0,"Login Test"],[1,"login@example.test"],[3,"Login Test"]]){fields[i].value=value;fields[i].dispatchEvent(new Event("input",{bubbles:true}));}fields[4].checked=true;fields[4].dispatchEvent(new Event("change",{bubbles:true}));})()'); // CHANGE: deterministic audio completion exercises the actual oath/form gate without playing a long recording.
        await capture('license-before-password'); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="I Affirm the Oath").click()'); // CHANGE
        await until('!!document.querySelector(".trellis-identity-gate input[aria-label=Username]")', 'identity credentials after licensing', 10000); // CHANGE
        await window.webContents.executeJavaScript('(async()=>{const root=document.querySelector(".trellis-identity-gate");root.querySelector("[aria-label=Username]").value="Restart Test";root.querySelector("[aria-label=Password]").value="isolated-login-test-password";root.querySelectorAll("input[type=password]")[1].value="isolated-login-test-password";const picker=root.querySelector(".trellis-city-picker");picker.open=true;const city=(await trellisGardenLibrary.cities()).cities[0],search=picker.querySelector("input");search.value=city.name;search.dispatchEvent(new Event("input"));})()'); // CHANGE
        await until('!!document.querySelector(".trellis-identity-gate .trellis-city-tree button")', 'home city catalog'); // CHANGE
        await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate .trellis-city-tree button").click()'); await capture('create-identity'); await capture('create-identity-narrow', true); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate input[type=checkbox]").checked'), true); // CHANGE
        await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate form").requestSubmit()'); // CHANGE
        await until('!document.querySelector(".trellis-identity-gate")&&TrellisIdentityGate.isReady(loginTestUi)', 'completed licensed identity'); // CHANGE
        const identity = await window.webContents.executeJavaScript('trellisIdentity.getSession()'); // CHANGE
        assert.equal(identity.username, 'Restart Test'); assert.equal(fs.existsSync(remembered), true); assert.equal(fs.readFileSync(remembered, 'utf8').includes('isolated-login-test-password'), false); // CHANGE
        assert.equal((await window.webContents.executeJavaScript('trellisIdentity.getStartupState()')).license.name, 'Login Test'); fs.writeFileSync(path.join(profile, 'expected-session.json'), JSON.stringify(identity)); fs.writeFileSync(path.join(output, 'identity-written.json'), JSON.stringify({ userData: app.getPath('userData'), identities: JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'trellis-identities', 'identities.json'), 'utf8')).length })); // CHANGE
        fs.writeFileSync(gardenPath, '<mxfile><diagram id="logout" name="Garden"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // CHANGE
        await until('!!document.querySelector("[data-project-launcher=open]")', 'authenticated Home'); await openSample(); // CHANGE
        await window.webContents.executeJavaScript('(()=>{const graph=loginTestUi.editor.graph;window.loginEditedCellId=graph.insertVertex(graph.getDefaultParent(),null,"Unsaved logout check",20,20,160,60).id;})()'); const saved = fs.readFileSync(remembered, 'utf8'), original = dialog.showMessageBox; dialog.showMessageBox = async () => ({ response: 0 }); // CHANGE: create actual unsaved content, not just an artificial modified flag.
        try { assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.lock()'), { ok: false, canceled: true }); } finally { dialog.showMessageBox = original; } // CHANGE
        assert.equal(fs.readFileSync(remembered, 'utf8'), saved); assert.equal(await window.webContents.executeJavaScript('loginTestUi.editor.graph.convertValueToString(loginTestUi.editor.graph.getModel().getCell(loginEditedCellId))'), 'Unsaved logout check'); assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.getSession()'), identity); // CHANGE
        await window.webContents.executeJavaScript('loginTestUi.getCurrentFile().setModified(false)'); // CHANGE
    } else if (phase === 'restore') { // CHANGE
        await until('TrellisIdentityGate.isReady(loginTestUi)&&!document.querySelector(".trellis-identity-gate")', 'remembered identity bypasses gate'); // CHANGE
        assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.getSession()'), JSON.parse(fs.readFileSync(path.join(profile, 'expected-session.json')))); // CHANGE
        await until('!!document.querySelector("[data-project-launcher=open]")', 'restored Home'); await openSample(); await window.webContents.executeJavaScript('(()=>{const graph=loginTestUi.editor.graph;graph.insertVertex(graph.getDefaultParent(),null,"Saved by logout",20,20,160,60);})()'); // CHANGE
        const original = dialog.showMessageBox; dialog.showMessageBox = async () => ({ response: 2 }); // CHANGE: verify Save and Log Out for an ordinary local project.
        try { assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.lock()'), { ok: true }); } finally { dialog.showMessageBox = original; } // CHANGE
        assert.match(fs.readFileSync(gardenPath, 'utf8'), /Saved by logout/); // NEW: the explicit save choice must persist the actual model edit.
        await until(gate + '?.textContent.includes("Log in")', 'logout returns to the gate'); assert.equal(fs.existsSync(remembered), false); assert.equal(await window.webContents.executeJavaScript('loginTestUi.getCurrentFile()===null'), true); await capture('login-existing'); // CHANGE
    } else { // CHANGE
        await until(gate + '?.textContent.includes("Log in")', 'signed-out restart gate'); assert.equal(await window.webContents.executeJavaScript('trellisIdentity.getSession()'), null); assert.equal(fs.existsSync(remembered), false); // CHANGE
        await window.webContents.executeJavaScript('void(window.loginRequestedOpen=TrellisGardenHome.openRequested(loginTestUi,{path:' + JSON.stringify(gardenPath) + '}));'); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('loginTestUi.getCurrentFile()===null'), true); await capture('login-existing-narrow', true); // CHANGE
        await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate input[type=password]").value="isolated-login-test-password";document.querySelector(".trellis-identity-gate form").requestSubmit()'); // CHANGE
        await until('loginTestUi.getCurrentFile()?.fileObject?.path===' + JSON.stringify(gardenPath) + '&&!loginTestUi.__trellisOpenOperation', 'requested file resumes after login'); assert.equal(await window.webContents.executeJavaScript('window.loginRequestedOpen'), true); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('!!document.querySelector(".trellis-identity-gate")'), false); // CHANGE
    } // CHANGE
    fs.writeFileSync(path.join(output, phase + '.json'), JSON.stringify({ ok: true, phase, osProtectedStorage: true, mandatoryLogin: true, identityLicense: true }, null, 2)); console.log(JSON.stringify({ ok: true, phase, output })); // CHANGE
    stage = 'shutdown'; dialog.showMessageBoxSync = () => 1; dialog.showMessageBox = async () => ({ response: 0 }); app.quit(); // CHANGE
} // CHANGE
run().catch(error => { console.error('Login test failed at ' + stage, error); clearTimeout(timeout); app.exit(1); }); // NEW
