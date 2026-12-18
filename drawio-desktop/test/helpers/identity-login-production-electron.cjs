if (process.env.TRELLIS_PHASE5_HIDDEN === '1') require('./phase5-hidden-windows.cjs'); // NEW: install after Electron initialization, before importing the production entry.
require('../../src/main/trellis-asset-scheme.cjs'); // NEW: production protocol privileges must precede app readiness.
/** Real main/preload/Home persistence checks; all files and credentials belong to an isolated test profile. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, dialog, session } = require('electron'); // NEW
const { createFixtureQuit } = require('./electron-shutdown.cjs'); // NEW
const quitFixture = createFixtureQuit(app, dialog); // NEW
const project = path.resolve(__dirname, '../..'); // NEW
const profile = path.resolve(process.env.TRELLIS_LOGIN_TEST_PROFILE || ''); // NEW
const phase = process.env.TRELLIS_LOGIN_TEST_PHASE; // NEW
if (path.dirname(profile) !== os.tmpdir() || !path.basename(profile).startsWith('trellis-identity-login-electron-') || !['create', 'restore', 'logged-out'].includes(phase)) throw new Error('Use only the isolated login test profile and a supported test phase.'); // NEW
const output = path.join(project, '.test-artifacts', 'identity-login', path.basename(profile)); // NEW
fs.mkdirSync(output, { recursive: true }); // NEW
for (const name of ['app-data/draw.io', 'documents', 'session']) fs.mkdirSync(path.join(profile, name), { recursive: true }); // CHANGE
app.setPath('appData', path.join(profile, 'app-data')); app.setPath('userData', path.join(profile, 'app-data', 'draw.io')); app.setPath('documents', path.join(profile, 'documents')); app.setPath('sessionData', path.join(profile, 'session')); // CHANGE: initialize every process against the same explicit disposable profile before creating a session.
app.disableHardwareAcceleration(); // CHANGE: production hidden windows retain Chromium's separate GPU process, matching the bounded Home fixture.
let window, stage = 'starting'; // NEW
let documentLoads = 0; // NEW
app.on('browser-window-created', (_event, created) => { if (!window || window.isDestroyed()) window = created; created.hide(); created.webContents.setBackgroundThrottling(false); created.webContents.on('did-finish-load', () => { if (created === window && ++documentLoads > 1) void created.webContents.executeJavaScript('Draw.loadPlugin(ui=>{window.loginTestUi=ui});void 0').catch(() => {}); }); /* CHANGE: retain a bounded observer if a generic document load occurs. */ created.webContents.on('did-fail-load', (_event, code, message) => console.error('Login test load failed:', code, message)); created.webContents.on('console-message', event => { if (event.level === 'error') console.error('Login test renderer:', event.message); }); }); // CHANGE: transient reference-loading windows must not replace the editor under test.
process.on('unhandledRejection', error => { console.error('Login test unhandled error:', error); quitFixture(1); }); // CHANGE
const timeout = setTimeout(() => { console.error('Identity login production smoke timed out: ' + phase + ' / ' + stage + ' / ' + window?.webContents.getURL()); quitFixture(1); }, 180000); // CHANGE
const stopFile = path.join(profile, phase + '.quit'); // NEW: parent and child share this validated disposable profile.
const parentControl = setInterval(() => { if (fs.existsSync(stopFile)) quitFixture(1); }, 100); // NEW
app.once('quit', () => clearInterval(parentControl)); // NEW
app.once('will-quit', () => clearTimeout(timeout)); // NEW: keep the failure bound active until native shutdown actually finishes.
app.on('before-quit', () => { if (stage !== 'shutdown') console.error('Unexpected test quit during:', stage); }); // NEW
/** Bound polling to the readiness condition; no arbitrary startup delay is needed. */ // NEW
async function until(expression, label, milliseconds = 90000) { // CHANGE
    stage = label; // NEW
    fs.writeFileSync(path.join(output, 'stage.json'), JSON.stringify({ phase, stage })); // NEW: retain bounded diagnostics without document content or credentials.
    const deadline = Date.now() + milliseconds; // CHANGE
    while (Date.now() < deadline) { // NEW
        let pollTimer; const result = window && await Promise.race([window.webContents.executeJavaScript(expression).catch(() => false), new Promise(resolve => { pollTimer = setTimeout(() => resolve(false), 2000); })]).finally(() => clearTimeout(pollTimer)); // CHANGE: a poll queued in a retired renderer may never settle; continue observing the replacement within the same readiness deadline.
        if (result) return result; // NEW
        await new Promise(resolve => setTimeout(resolve, 200)); // NEW
    } // NEW
    console.error('Login UI state:', await window.webContents.executeJavaScript("({gate:document.querySelector('.trellis-identity-gate')?.textContent,gateVersion:window.loginTestUi?.__trellisIdentityGate?.version,busy:window.loginTestUi?.__trellisIdentityGate?.busy,session:!!window.loginTestUi?.__trellisIdentityGate?.session,mode:window.loginTestUi?.__trellisGardenHome.mode,currentFile:!!window.loginTestUi?.getCurrentFile(),opening:document.querySelector('.trellis-garden-loading')?.textContent,openingError:window.loginSampleError,dialogTypes:window.loginTestUi?.dialogs?.map(dialog=>dialog.container?.firstChild?.className)})")); // CHANGE: summarize readiness without identity data, even when the observer is awaiting replacement.
    console.error('Login backend readiness:', await window.webContents.executeJavaScript("Promise.race([trellisIdentity.getStartupState().then(value=>({session:!!value.session,licenseStatus:value.licenseStatus}),error=>({error:error.message})),new Promise(resolve=>setTimeout(()=>resolve({pending:true}),2000))])")); // CHANGE: distinguish renderer navigation from a blocked startup request without logging credentials.
    throw new Error('Timed out waiting for ' + label); // NEW
} // NEW
async function run() { // CHANGE
    stage = 'Electron ready'; await app.whenReady(); // NEW
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, callback) => callback({ cancel: true })); // NEW
    stage = 'main import'; await import(pathToFileURL(path.join(project, 'src/main/electron.js'))); // CHANGE
    await until('!!window.Draw?.loadPlugin && !!window.TrellisIdentityGate && !!window.trellisIdentity', 'Home and preload'); // CHANGE
    await window.webContents.executeJavaScript('Draw.loadPlugin(ui => { window.loginTestUi = ui; });void 0;'); // CHANGE: do not await an editor callback queued behind the identity gate being tested.
    const remembered = path.join(app.getPath('userData'), 'trellis-identities', 'remembered-session.json'), gardenPath = path.join(profile, 'documents', 'Logout test.drawio'); // CHANGE
    const gate = 'document.querySelector(".trellis-identity-gate")'; // CHANGE
    /** Capture actual production surfaces at the agreed viewport matrix, including short-window footer geometry. */ // NEW
    async function capture(name, width = 1440, height = 900) { // CHANGE
        window.setContentSize(width, height); // CHANGE
        await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
        const frame = window.webContents.isOffscreen() ? await require('./capture-offscreen.cjs')(window) : await window.webContents.capturePage();
        assert.ok(!frame.isEmpty(), name);
        fs.writeFileSync(path.join(output, name + '.png'), frame.toPNG());
        fs.writeFileSync(path.join(output, name + '.html'), await window.webContents.executeJavaScript('document.documentElement.outerHTML'));
        const metrics = await window.webContents.executeJavaScript('(()=>{const panel=document.querySelector(".trellis-identity-gate-panel"),footer=panel?.querySelector("footer"),rect=footer?.getBoundingClientRect();return {width:innerWidth,height:innerHeight,overflow:!!panel&&(panel.scrollWidth>panel.clientWidth+1||panel.querySelector(".trellis-identity-gate-body").scrollWidth>panel.querySelector(".trellis-identity-gate-body").clientWidth+1),footerVisible:!rect||rect.top>=0&&rect.bottom<=innerHeight+1,bodyOverflow:!!panel&&panel.querySelector(".trellis-identity-gate-body").scrollHeight>panel.querySelector(".trellis-identity-gate-body").clientHeight}})()'); // CHANGE
        assert.equal(metrics.overflow, false, name + ' must not overflow horizontally'); assert.equal(metrics.footerVisible, true, name + ' must keep navigation visible'); fs.writeFileSync(path.join(output, name + '.json'), JSON.stringify(metrics)); // CHANGE
    } // CHANGE
    /** Exercise native Tab/Shift+Tab at the shell boundary without clicking an editor control. */ // NEW
    async function checkKeyboard() { // NEW
        if (window.webContents.isOffscreen()) await require('./phase5-hidden-windows.cjs').focusOffscreen(window);
        else window.webContents.focus();
        await window.webContents.executeJavaScript('(()=>{const gate=document.querySelector(".trellis-identity-gate"),items=[...gate.querySelectorAll("button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary,a[href]")].filter(item=>item.getClientRects().length&&(!item.closest("details:not([open])")||item.tagName==="SUMMARY"));window.loginFirstControl=items[0];window.loginLastControl=items.at(-1);window.loginLastControl.focus();})()');
        assert.equal(await window.webContents.executeJavaScript('document.activeElement===loginLastControl'), true, 'last control receives focus before Tab');
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); await until('document.activeElement===loginFirstControl', 'keyboard forward wrap', 5000); // NEW
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['shift'] }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers: ['shift'] }); await until('document.activeElement===loginLastControl', 'keyboard backward wrap', 5000); // NEW
    } // NEW
    async function captureMatrix(name) { // NEW
        for (const [width, height] of [[1440, 900], [1280, 720], [480, 820], [360, 640]]) { await window.webContents.executeJavaScript('void(document.querySelector(".trellis-identity-gate-body").scrollTop=0)'); await capture(name + '-' + width + 'x' + height, width, height); if (await window.webContents.executeJavaScript('(()=>{const body=document.querySelector(".trellis-identity-gate-body");return body.scrollHeight>body.clientHeight+1})()')) { await window.webContents.executeJavaScript('void(document.querySelector(".trellis-identity-gate-body").scrollTop=10000)'); await capture(name + '-bottom-' + width + 'x' + height, width, height); } } // CHANGE: inspect both ends of every scrollable screen at each viewport.
        await checkKeyboard(); window.setContentSize(1280, 720); await window.webContents.setZoomFactor(1.25); await capture(name + '-125-percent', 1280, 720); await window.webContents.setZoomFactor(1); // NEW: exercise the effective viewport at Windows-style scaling without changing the user's display.
    } // NEW
    /** Verify the real anchored account panel against both host layouts and effective display scaling. */ // CHANGE
    async function captureAccounts() { // CHANGE
        if (process.env.TRELLIS_LOGIN_FUNCTIONAL_ONLY === '1') { console.log('LOGIN_CHECK: account visual matrix skipped; authentication/document checks remain enabled'); return; } // NEW: isolate startup/logout regressions while separately reporting account-layout failures.
        await until('!loginTestUi.spinner?.active&&!loginTestUi.__trellisCheckingDrafts&&!window.__trellisClosing&&!loginTestUi.__trellisGardenOpening', 'startup discovery settled before account captures'); // CHANGE: the first visible Home may still be replaced by startup recovery discovery.
        const maximized = window.isMaximized(), minimum = window.getMinimumSize(), resizable = window.isResizable(); window.unmaximize(); window.setMinimumSize(240, 320); window.setResizable(true); // CHANGE: production window constraints must not silently turn every narrow capture into a desktop frame.
        for (const host of ['home', 'library']) { // CHANGE
            if (host === 'library') { await window.webContents.executeJavaScript('TrellisGardenHome.showProjects(loginTestUi)'); await until('!!loginTestUi.__trellisGardenHome.accountHost?.querySelector("summary")', 'library account mounted'); } // CHANGE
            const hostExpression = host === 'home' ? 'document.querySelector(".trellis-splash-account-host")' : 'loginTestUi.__trellisGardenHome.accountHost'; // CHANGE
            for (const [width, height, zoom] of [[1440, 900, 1], [360, 640, 1], [1280, 720, 1.25]]) { // CHANGE
                window.setContentSize(width, height); await window.webContents.setZoomFactor(zoom); // CHANGE
                await window.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); await until('!!(' + hostExpression + ')?.querySelector("summary")', host + ' account mounted after resize'); await window.webContents.executeJavaScript('window.loginAccountHost=' + hostExpression); // CHANGE: measurements and captures must refer to the live resized surface.
                await window.webContents.executeJavaScript('(()=>{const host=loginAccountHost,details=host.querySelector(".trellis-account-menu"),trigger=details.querySelector("summary");details.open=false;window.loginAccountName=host.querySelector(".trellis-account-name").textContent;trigger.click();host.querySelector(".trellis-account-name").textContent="A_very_long_Trellis_username_for_responsive_account_controls";trigger.scrollIntoView({block:"center"});window.dispatchEvent(new Event("resize"));})()'); // CHANGE: set the visual stress case after activation refreshes the real username.
                await until('loginAccountHost.querySelector(".trellis-account-menu").open&&loginAccountHost.querySelector(".trellis-account-panel").getBoundingClientRect().height>0', host + ' account visible'); // CHANGE
                assert.deepEqual(window.getContentSize(), [width, height], 'Account captures must use the requested viewport'); // CHANGE
                await window.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
                const metrics = await window.webContents.executeJavaScript('(()=>{const panel=loginAccountHost.querySelector(".trellis-account-panel"),rect=panel.getBoundingClientRect(),host=loginAccountHost.closest(".trellis-splash-root,.trellis-projects-root").getBoundingClientRect(),points=[[rect.left+8,rect.top+8],[rect.right-8,rect.top+8],[rect.left+8,rect.bottom-8],[rect.right-8,rect.bottom-8]];return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:innerWidth,height:innerHeight,host:{left:host.left,right:host.right,top:host.top,bottom:host.bottom},overflow:panel.scrollWidth>panel.clientWidth+1,unclipped:points.every(([x,y])=>{const hit=document.elementFromPoint(x,y);return !!hit&&panel.contains(hit)}),actions:[...panel.querySelectorAll("button")].map(button=>button.querySelector(".trellis-member-action-label")?.textContent ?? button.textContent)}})()'); // CHANGE
                if (!metrics.unclipped) {
                    const hits = await window.webContents.executeJavaScript(`(() => {
                        const panel = loginAccountHost.querySelector('.trellis-account-panel');
                        const { left, right, top, bottom } = panel.getBoundingClientRect();
                        return [[left+8,top+8],[right-8,top+8],[left+8,bottom-8],[right-8,bottom-8]].map(([x,y]) => {
                            const hit = document.elementFromPoint(x,y);
                            return { x, y, inside: panel.contains(hit), tag: hit?.tagName, classes: hit?.getAttribute('class'),
                                owner: hit?.parentElement?.className, rect: hit?.getBoundingClientRect().toJSON(), panelStyle: panel.style.cssText };
                        });
                    })()`);
                    console.error('Account panel hit test', JSON.stringify({ host, zoom, metrics, hits }));
                }
                assert.ok(metrics.left >= -1 && metrics.right <= metrics.width + 1 && metrics.top >= -1 && metrics.bottom <= metrics.height + 1, JSON.stringify(metrics)); assert.equal(metrics.overflow, false, host + ' account horizontal overflow'); assert.equal(metrics.unclipped, true, host + ' account must escape host clipping'); // CHANGE
                assert.ok(metrics.left >= metrics.host.left && metrics.right <= metrics.host.right && metrics.top >= metrics.host.top && metrics.bottom <= metrics.host.bottom, JSON.stringify(metrics)); fs.writeFileSync(path.join(output, 'account-' + host + '-' + width + 'x' + height + '-zoom-' + zoom + '.geometry.json'), JSON.stringify(metrics)); // CHANGE
                for (const label of ['Messages', 'User settings', 'Change password', 'Connect a device', 'Manage devices', 'Log out']) assert.ok(metrics.actions.includes(label), label); // CHANGE
                await capture('account-' + host + '-' + width + 'x' + height + (zoom === 1 ? '' : '-125-percent'), width, height); // CHANGE
                await window.webContents.executeJavaScript('void(loginAccountHost.querySelector(".trellis-account-panel").scrollTop=10000)'); await capture('account-' + host + '-bottom-' + width + 'x' + height + (zoom === 1 ? '' : '-125-percent'), width, height); // CHANGE
                await window.webContents.executeJavaScript('(()=>{loginAccountHost.querySelector("summary").click();loginAccountHost.querySelector(".trellis-account-name").textContent=loginAccountName;})()'); // CHANGE
            } // CHANGE
            await window.webContents.setZoomFactor(1); window.setContentSize(1440, 900); await window.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // CHANGE
            await window.webContents.executeJavaScript('window.loginAccountHost=' + hostExpression + ';loginAccountHost.querySelector("summary").scrollIntoView({block:"center"});loginAccountHost.querySelector("summary").click()'); await capture('account-' + host + '-normal', 1440, 900); // CHANGE
            await window.webContents.executeJavaScript('[...loginAccountHost.querySelectorAll("button")].find(b=>(b.querySelector(".trellis-member-action-label")?.textContent ?? b.textContent)==="Messages").click()'); await until('!!document.querySelector(".trellis-member-hub:not([hidden]) .trellis-member-back")&&!loginAccountHost.querySelector(".trellis-account-menu").open', host + ' Messages opens above account'); // CHANGE: wait for the inbox header, not an intermediate account-view panel.
            await window.webContents.executeJavaScript('document.querySelector(".trellis-member-back").click()'); await until('loginAccountHost.querySelector(".trellis-account-menu").open', host + ' Messages returns to account'); await window.webContents.executeJavaScript('loginAccountHost.querySelector("summary").click()'); // CHANGE
            await window.webContents.setZoomFactor(1); window.setContentSize(360, 640); // CHANGE
            await window.webContents.executeJavaScript('(()=>{const trigger=loginAccountHost.querySelector("summary");trigger.scrollIntoView({block:"center"});trigger.click();[...loginAccountHost.querySelectorAll("button")].find(b=>b.textContent==="User settings").click();})()'); // CHANGE
            await until('!!document.querySelector(".trellis-settings-dialog .trellis-city-picker")', host + ' saved settings loaded'); assert.doesNotMatch(await window.webContents.executeJavaScript('document.querySelector(".trellis-settings-dialog .trellis-city-picker>summary").textContent'), /Choose a home city/); await capture('account-' + host + '-settings-narrow', 360, 640); // CHANGE: User settings opens the shared Settings dialog.
            await window.webContents.executeJavaScript('(()=>{[...document.querySelectorAll(".trellis-settings-dialog button")].find(b=>b.textContent==="Cancel").click();loginAccountHost.querySelector("summary").click();[...loginAccountHost.querySelectorAll("button")].find(b=>b.textContent==="Change password").click();})()'); await capture('account-' + host + '-password-narrow', 360, 640); // CHANGE
            await window.webContents.executeJavaScript('loginAccountHost.querySelector("input").focus()'); window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await until('!loginAccountHost.querySelector(".trellis-account-menu").open&&document.activeElement===loginAccountHost.querySelector("summary")', host + ' account Escape restores focus', 5000); // CHANGE
            if (host === 'library') await window.webContents.executeJavaScript('loginTestUi.hideDialog()'); // CHANGE
        } // CHANGE
        await window.webContents.setZoomFactor(1); window.setMinimumSize(...minimum); window.setResizable(resizable); if (maximized) window.maximize(); else window.setContentSize(1440, 900); // CHANGE
    } // CHANGE
    async function openSample() { // CHANGE
        await until('!loginTestUi.spinner?.active&&!loginTestUi.__trellisCheckingDrafts&&!window.__trellisClosing&&!loginTestUi.__trellisGardenOpening', 'startup discovery settled'); // NEW: a visible Home can precede completion of its existing asynchronous startup discovery.
        stage = 'opening sample garden'; fs.writeFileSync(path.join(output, 'stage.json'), JSON.stringify({ phase, stage })); // NEW
        await window.webContents.executeJavaScript('window.loginSampleSettled=false;window.loginSampleError=null;void(window.loginSampleOpen=TrellisGardenHome.openRequested(loginTestUi,{path:' + JSON.stringify(gardenPath) + '}).catch(error=>{window.loginSampleError=error.message}).finally(()=>{window.loginSampleSettled=true}));'); // CHANGE: path assignment precedes initialization; observe the actual native opening promise.
        await until('window.loginSampleSettled&&!window.loginSampleError&&loginTestUi.getCurrentFile()?.fileObject?.path===' + JSON.stringify(gardenPath) + '&&!loginTestUi.__trellisOpenOperation&&!loginTestUi.__trellisGardenOpening&&!loginTestUi.openingFile', 'sample garden opened', 30000); // CHANGE: draft/logout edits start only after initialization, within the same opening deadline.
        await window.webContents.executeJavaScript('void(loginTestUi.getCurrentFile().isAutosave=()=>false)'); await until('!loginTestUi.getCurrentFile().savingFile&&!loginTestUi.getCurrentFile().__trellisLocalSavePending', 'sample save idle');
        await window.webContents.executeJavaScript(`(${require('./diagram-view.cjs')})(loginTestUi.editor.graph)`);
        await until("!loginTestUi.editor.graph.__trellisGeographic.active()", "Diagram mode"); // NEW: isolate the explicit logout choice from automatic saving of this fixture.
    } // CHANGE
    if (phase === 'create') { // CHANGE
        await until(gate + '?.textContent.includes("Create identity") && !document.querySelector(".trellis-identity-gate").inert', 'mandatory startup gate'); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('!!loginTestUi.getCurrentFile()||!!document.querySelector(".trellis-projects-root")'), false); // CHANGE
        assert.match(await window.webContents.executeJavaScript('trellisGardenLibrary.listLocal().then(()=>"unexpected access",error=>error.message)'), /Log in/); // CHANGE
        await captureMatrix('login-empty'); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Connect existing identity").click()'); await captureMatrix('connect-identity'); // CHANGE
        if (await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate").textContent.includes("Choose setup file")')) {
            const setupPath = path.join(profile, 'approved-setup-with-a-long-display-filename-for-the-new-computer.json'); fs.writeFileSync(setupPath, '{}'); const originalPicker = dialog.showOpenDialog; dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [setupPath] }); // NEW
            try { await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Choose setup file").click()'); await until('document.querySelector(".trellis-identity-filename")?.textContent.includes("approved-setup")&&!loginTestUi.__trellisIdentityGate.busy', 'setup filename'); dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }); await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Choose setup file").click()'); await until('!loginTestUi.__trellisIdentityGate.busy', 'canceled setup picker'); assert.match(await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-filename").textContent'), /approved-setup/); await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate input[type=password]").value="invalid-test-package";document.querySelector(".trellis-identity-gate form").requestSubmit()'); await until('!!document.querySelector(".trellis-identity-gate [data-feedback-tone=error]")&&!loginTestUi.__trellisIdentityGate.busy', 'import retry error'); await capture('connection-retry-long-filename', 360, 640); } finally { dialog.showOpenDialog = originalPicker; } // NEW
        } else {
            assert.match(await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate").textContent'), /Open the connection link/);
        }
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Back to log in").click()'); // CHANGE
        await until(gate + '?.textContent.includes("Create identity")', 'onboarding alternatives'); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Create identity").click()'); // CHANGE
        await captureMatrix('introduction'); // NEW
        assert.equal(await window.webContents.executeJavaScript('!!document.querySelector(".trellis-identity-gate input[type=password]")'), false); // CHANGE
        await window.webContents.executeJavaScript('(()=>{const root=document.querySelector(".trellis-identity-gate");[...root.querySelectorAll("button")].find(b=>b.textContent==="Continue to terms").click();})()');
        await window.webContents.executeJavaScript('(()=>{const root=document.querySelector(".trellis-identity-gate");[...root.querySelectorAll("button")].find(b=>b.textContent==="I have read the oath").click();root.querySelector("[value=ordinary]").click();const fields=root.querySelectorAll("input:not([type=radio])");for(const [i,value] of [[0,"Login Test"],[1,"login@example.test"],[2,"Login Test"]]){fields[i].value=value;fields[i].dispatchEvent(new Event("input",{bubbles:true}));}fields[3].checked=true;fields[3].dispatchEvent(new Event("change",{bubbles:true}));})()');
        await captureMatrix('terms-and-oath'); await window.webContents.executeJavaScript('void(document.querySelector(".trellis-identity-gate-body").scrollTop=10000)'); await capture('terms-and-oath-form', 1440, 900); await capture('terms-and-oath-form-narrow', 360, 640); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(b=>b.textContent==="Accept and continue").click()'); // CHANGE
        await until('!!document.querySelector(".trellis-identity-gate input[aria-label=Username]")', 'identity credentials after licensing', 10000); // CHANGE
        await window.webContents.executeJavaScript('(async()=>{const root=document.querySelector(".trellis-identity-gate");root.querySelector("[aria-label=Username]").value="Restart Test";root.querySelector("[aria-label=Password]").value="isolated-login-test-password";root.querySelectorAll("input[type=password]")[1].value="isolated-login-test-password";const picker=root.querySelector(".trellis-city-picker");picker.open=true;const city=(await trellisGardenLibrary.cities()).cities[0],search=picker.querySelector("input");search.value=city.name;search.dispatchEvent(new Event("input"));})()'); // CHANGE
        await until('!!document.querySelector(".trellis-identity-gate .trellis-city-tree button")', 'home city catalog'); // CHANGE
        await capture('city-picker-narrow', 360, 640); // NEW
        await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate .trellis-city-tree button").click()'); await captureMatrix('create-identity'); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate input[type=checkbox]").checked'), true); // CHANGE
        await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate form").requestSubmit()'); // CHANGE
        await until('!!document.querySelector("[data-profile-field=aboutMe]")', 'required personal profile'); // CHANGE
        await window.webContents.executeJavaScript('document.querySelector("[data-profile-name=nickname]").click();document.querySelector("[data-profile-field=displayName]").value="Garden Test";document.querySelector("[data-profile-field=aboutMe]").value="I grow food and teach.";document.querySelector("[data-profile-field=phone]").value="555-0100"'); await captureMatrix('personal-profile'); // CHANGE
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-identity-gate button")].find(button=>button.textContent==="Save profile").click()'); // NEW
        await until('!document.querySelector(".trellis-identity-gate")&&TrellisIdentityGate.isReady(loginTestUi)', 'completed licensed identity'); // CHANGE
        const identity = await window.webContents.executeJavaScript('trellisIdentity.getSession()'); // CHANGE
        assert.equal((await window.webContents.executeJavaScript('trellisIdentity.getSession().then(session=>trellisIdentity.getProfile(session))')).profile.phone, '555-0100'); // NEW
        assert.equal(identity.username, 'Restart Test'); assert.equal(fs.existsSync(remembered), true); assert.equal(fs.readFileSync(remembered, 'utf8').includes('isolated-login-test-password'), false); // CHANGE
        await until('[...document.querySelectorAll(".trellis-saved-license-card button")].some(b=>b.textContent.includes("License & Permissions"))', 'Home license review');
        await window.webContents.executeJavaScript('[...document.querySelectorAll(".trellis-saved-license-card button")].find(b=>b.textContent.includes("License & Permissions")).click()');
        assert.equal(await window.webContents.executeJavaScript('document.querySelectorAll("dialog.trellis-terms-review[open] details").length'), 3);
        await window.webContents.executeJavaScript('document.querySelector("dialog.trellis-terms-review button").click()');
        const acceptance = (await window.webContents.executeJavaScript('trellisIdentity.getStartupState()')).license; assert.equal(acceptance.name, 'Login Test'); assert.equal(acceptance.version, '3'); assert.equal(acceptance.path, undefined); assert.equal(acceptance.organization, undefined); fs.writeFileSync(path.join(profile, 'expected-session.json'), JSON.stringify(identity)); fs.writeFileSync(path.join(output, 'identity-written.json'), JSON.stringify({ userData: app.getPath('userData'), identities: JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'trellis-identities', 'identities.json'), 'utf8')).length })); // CHANGE
        fs.writeFileSync(gardenPath, '<mxfile><diagram id="logout" name="Garden"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'); // CHANGE
        await until('!!document.querySelector("[data-project-launcher=open]")', 'authenticated Home'); await captureAccounts(); await openSample(); // CHANGE
        await window.webContents.executeJavaScript('(()=>{const graph=loginTestUi.editor.graph;window.loginEditedCellId=graph.insertVertex(graph.getDefaultParent(),null,"Unsaved logout check",20,20,160,60).id;})()'); const saved = fs.readFileSync(remembered, 'utf8'), original = dialog.showMessageBox; dialog.showMessageBox = async () => ({ response: 0 }); // CHANGE: create actual unsaved content, not just an artificial modified flag.
        try { assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.lock()'), { ok: false, canceled: true }); } finally { dialog.showMessageBox = original; } // CHANGE
        assert.equal(fs.readFileSync(remembered, 'utf8'), saved); assert.equal(await window.webContents.executeJavaScript('loginTestUi.editor.graph.convertValueToString(loginTestUi.editor.graph.getModel().getCell(loginEditedCellId))'), 'Unsaved logout check'); assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.getSession()'), identity); // CHANGE
        await window.webContents.executeJavaScript('loginTestUi.getCurrentFile().setModified(false)'); // CHANGE
    } else if (phase === 'restore') { // CHANGE
        await until('!!window.loginTestUi&&TrellisIdentityGate.isReady(loginTestUi)&&!document.querySelector(".trellis-identity-gate")', 'remembered identity bypasses gate'); // CHANGE: readiness may precede the plugin observer on a restored profile.
        assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.getSession()'), JSON.parse(fs.readFileSync(path.join(profile, 'expected-session.json')))); // CHANGE
        await until('!!document.querySelector("[data-project-launcher=open]")', 'restored Home'); await openSample(); await window.webContents.executeJavaScript('(()=>{const graph=loginTestUi.editor.graph;graph.insertVertex(graph.getDefaultParent(),null,"Saved by logout",20,20,160,60);})()'); // CHANGE
        const original = dialog.showMessageBox; dialog.showMessageBox = async () => ({ response: 2 }); // CHANGE: verify Save and Log Out for an ordinary local project.
        try { assert.deepEqual(await window.webContents.executeJavaScript('trellisIdentity.lock()'), { ok: true }); } finally { dialog.showMessageBox = original; } // CHANGE
        assert.match(fs.readFileSync(gardenPath, 'utf8'), /Saved by logout/); // NEW: the explicit save choice must persist the actual model edit.
        await until(gate + '?.textContent.includes("Log in")', 'logout returns to the gate'); assert.equal(fs.existsSync(remembered), false); assert.equal(await window.webContents.executeJavaScript('loginTestUi.getCurrentFile()===null'), true); await captureMatrix('login-existing'); // CHANGE
    } else { // CHANGE
        await until(gate + '?.textContent.includes("Log in")', 'signed-out restart gate'); assert.equal(await window.webContents.executeJavaScript('trellisIdentity.getSession()'), null); assert.equal(fs.existsSync(remembered), false); // CHANGE
        assert.deepEqual(await window.webContents.executeJavaScript('(()=>{const panel=document.querySelector(".trellis-identity-gate");return {general:panel.textContent.includes("License information & support"),private:panel.textContent.includes("login@example.test"),avatar:!!panel.querySelector(".trellis-avatar-image")};})()'), { general: true, private: false, avatar: false }); // NEW
        await window.webContents.executeJavaScript('void(window.loginRequestedOpen=TrellisGardenHome.openRequested(loginTestUi,{path:' + JSON.stringify(gardenPath) + '}));'); // CHANGE
        assert.equal(await window.webContents.executeJavaScript('loginTestUi.getCurrentFile()===null'), true); await capture('login-existing-restart', 480, 820); // CHANGE
        await window.webContents.executeJavaScript('document.querySelector(".trellis-identity-gate input[type=password]").value="isolated-login-test-password";document.querySelector(".trellis-identity-gate form").requestSubmit()'); // CHANGE
        await until('window.loginTestUi?.getCurrentFile()?.fileObject?.path===' + JSON.stringify(gardenPath) + '&&!loginTestUi.__trellisOpenOperation', 'requested file resumes after login'); assert.equal(documentLoads, 1); assert.equal(await window.webContents.executeJavaScript('window.loginRequestedOpen'), true); // CHANGE: preferences never replace the renderer or retire its pending opening promise.
        assert.equal(await window.webContents.executeJavaScript('!!document.querySelector(".trellis-identity-gate")'), false); // CHANGE
    } // CHANGE
    fs.writeFileSync(path.join(output, phase + '.json'), JSON.stringify({ ok: true, phase, osProtectedStorage: true, mandatoryLogin: true, identityLicense: true }, null, 2)); console.log(JSON.stringify({ ok: true, phase, output })); // CHANGE
    stage = 'shutdown'; quitFixture(0); // CHANGE
} // CHANGE
run().catch(error => { console.error('Login test failed at ' + stage, error); clearTimeout(timeout); quitFixture(1); }); // CHANGE
