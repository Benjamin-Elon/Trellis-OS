/** Real Chromium coverage for gate readiness, dot animation, reduced motion and responsive reveal. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), output = path.join(project, '.test-artifacts/identity-loading', String(process.pid)); // NEW
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile')); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('Login loading renderer timed out'); app.exit(1); }, 60000); app.once('will-quit', () => clearTimeout(watchdog)); // NEW

/** Controlled bridges hold each read independently while all presentation code remains production code. */ // NEW
function setup() { // NEW
    window.trellisIdentity = { getStartupState: () => new Promise(resolve => { window.finishCredentials = resolve; }), list: () => new Promise(resolve => { window.finishIdentities = resolve; }), getSession: async () => null, onStatus() {}, onLocked() {} }; // NEW
    window.trellisGardenLibrary = { list: async () => ({ gardens: [] }), listLocal: async () => ({ gardens: [] }) }; // NEW
    window.electron = { request(input, done) { if (input.action === 'getTrellisSplashBackground') done('trellis-garden-sunrise.png'); }, registerMsgListener() {} }; // NEW
    const actions = new Map(); // NEW
    window.loadingUi = { container: document.getElementById('editor'), actions: { get: id => actions.get(id), addAction(id, funct) { const action = { funct }; actions.set(id, action); return action; } }, menus: { get: () => null }, editor: { graph: {}, addListener() {} }, getCurrentFile: () => null, showSplash() {}, checkDrafts() {}, fileLoaded() {}, hideDialog() {} }; // NEW
    TrellisGardenHome.install(loadingUi); void TrellisIdentityGate.ensure(loadingUi); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: true } }), run = code => win.webContents.executeJavaScript(code); // NEW
    async function capture(name) { // NEW
        // After a resize the offscreen compositor may still have the previous
        // surface. Wait for a fresh paint before taking the screenshot.
        const painted = new Promise(resolve => win.webContents.once('paint', (_event, _dirty, image) => resolve(image)));
        win.webContents.invalidate();
        const image = await painted;
        assert.ok(!image.isEmpty(), name);
        fs.writeFileSync(path.join(output, name + '.png'), image.toPNG());
    } // NEW
    try { // NEW
        const html = path.join(output, 'loading.html'); // NEW
        fs.writeFileSync(html, '<!doctype html><html><head><base href="' + pathToFileURL(webapp + path.sep).href + '"><link rel="stylesheet" href="styles/grapheditor.css"><link rel="stylesheet" href="styles/trellis-splash.css"></head><body class="geEditor geClassic"><main id="editor"></main></body></html>'); // NEW
        await win.loadFile(html); // NEW
        for (const name of ['trellis-project-location.js', 'trellis-splash.js', 'trellis-garden-home.js', 'trellis-identity-gate.js']) await run(fs.readFileSync(path.join(webapp, 'js', name), 'utf8')); // NEW
        await run('(' + setup.toString() + ')()'); await run('loadingUi.__trellisIdentityGate.chrome.trellisSplashVisualReady'); // NEW
        assert.equal(await run('!!document.querySelector(".trellis-identity-gate form")'), false); // NEW
        assert.equal(await run('document.querySelector(".trellis-splash-backdrop").classList.contains("trellis-splash-has-image")'), true); // NEW
        assert.equal(await run('document.querySelector(".trellis-splash-brand-mark").getBoundingClientRect().height'), 80); // NEW
        // Headless Windows often defaults to reduced motion. Exercise both media
        // values explicitly without changing any desktop accessibility settings.
        win.webContents.debugger.attach('1.3');
        await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        assert.equal(await run('matchMedia("(prefers-reduced-motion: no-preference)").matches'), true);
        const animation = await run(`(()=>{ // NEW
            const heading=document.querySelector('.trellis-identity-gate h1'),dots=[...heading.querySelectorAll('.trellis-identity-loading-dots>span')],animations=heading.getAnimations({subtree:true}); // NEW
            animations.forEach(animation=>animation.pause()); // NEW
            return {count:animations.length,label:heading.getAttribute('aria-label'),samples:[100,600,1100].map(time=>{animations.forEach(animation=>animation.currentTime=time);const rect=heading.getBoundingClientRect();return {dots:dots.map(dot=>getComputedStyle(dot).visibility),x:rect.x,width:rect.width};})}; // NEW
        })()`); // NEW
        assert.equal(animation.count, 2); assert.equal(animation.label, 'Loading user credentials…'); // CHANGE
        assert.equal(await run('document.querySelector(".trellis-identity-gate h1").textContent'), 'Loading user credentials...'); // CHANGE
        assert.equal(await run('(()=>{const intro=document.querySelector(".trellis-identity-gate-intro");return intro.hidden&&getComputedStyle(intro).display==="none"&&intro.textContent===""&&!document.querySelector(".trellis-identity-gate").textContent.includes("Opening Trellis");})()'), true); // NEW
        assert.deepEqual(animation.samples.map(sample => sample.dots), [['visible', 'hidden', 'hidden'], ['visible', 'visible', 'hidden'], ['visible', 'visible', 'visible']]); // NEW
        assert.equal(new Set(animation.samples.map(sample => sample.x + ':' + sample.width)).size, 1); // NEW
        await capture('loading-desktop'); // NEW
        await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); // NEW
        assert.deepEqual(await run('[...document.querySelectorAll(".trellis-identity-loading-dots>span")].map(dot=>({visibility:getComputedStyle(dot).visibility,animation:getComputedStyle(dot).animationName}))'), Array.from({ length: 3 }, () => ({ visibility: 'visible', animation: 'none' }))); // NEW
        await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] }); win.webContents.debugger.detach(); // NEW
        for (const [width, height, zoom] of [[360, 640, 1], [1280, 720, 1.25]]) { // NEW
            win.setContentSize(width, height); await win.webContents.setZoomFactor(zoom); await capture('loading-' + width + '-zoom-' + zoom); // NEW
            assert.equal(await run('(()=>{const panel=document.querySelector(".trellis-identity-gate-panel"),button=panel.querySelector("button"),rect=button.getBoundingClientRect();return panel.scrollWidth<=panel.clientWidth+1&&rect.top>=0&&rect.bottom<=innerHeight;})()'), true); // NEW
            assert.equal(await run('(()=>{const heading=document.querySelector(".trellis-identity-gate h1");return heading.scrollWidth<=heading.clientWidth+1;})()'), true); // NEW
            assert.equal(await run('(()=>{const dots=document.querySelector(".trellis-identity-loading-dots"),word=document.createRange();word.selectNodeContents(dots.previousSibling);return Math.abs(word.getBoundingClientRect().bottom-dots.getBoundingClientRect().bottom)<3;})()'), true); // NEW: dots must remain on the same line as the final word.
        } // NEW
        await win.webContents.setZoomFactor(1); win.setContentSize(1440, 900); // NEW
        await run('window.loadingBackdrop=document.querySelector(".trellis-splash-backdrop");window.loadingDots=document.querySelector(".trellis-identity-loading-dots");finishCredentials({session:null,licenseStatus:"required",license:null});void 0;'); // CHANGE
        assert.equal(await run('document.querySelector(".trellis-identity-gate h1").getAttribute("aria-label")'), 'Loading user credentials…'); assert.equal(await run('document.querySelector(".trellis-identity-gate h1").textContent'), 'Loading user credentials...'); // CHANGE
        assert.equal(await run('document.querySelector(".trellis-identity-loading-dots")===loadingDots&&!document.querySelector(".trellis-identity-gate").textContent.includes("Loading your identities")'), true); // NEW
        await capture('loading-identities-desktop'); // NEW
        assert.equal(await run('!!document.querySelector(".trellis-identity-gate form")'), false); // NEW
        await run('finishIdentities({session:null,identities:[{id:"alice",username:"Alice"}]});void 0;'); // NEW
        assert.deepEqual(await run('(()=>{const gate=document.querySelector(".trellis-identity-gate");return {form:!!gate.querySelector("form"),backdrop:gate.firstChild===loadingBackdrop,focus:document.activeElement===gate.querySelector("select"),busy:gate.querySelector(".trellis-identity-gate-body").hasAttribute("aria-busy"),dots:!!gate.querySelector(".trellis-identity-loading-dots")};})()'), { form: true, backdrop: true, focus: true, busy: false, dots: false }); // NEW
        await capture('login-desktop'); win.setContentSize(360, 640); await capture('login-narrow'); // NEW
        assert.equal(await run('(()=>{const panel=document.querySelector(".trellis-identity-gate-panel");return panel.scrollWidth<=panel.clientWidth+1;})()'), true); // NEW
        console.log('IDENTITY_LOADING_OK ' + output); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
