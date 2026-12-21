/** Render the real required-profile gate and compare its shared crop controls with settings. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const { captureHiddenFrame } = require('./renderer-observation.cjs');
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'), output = path.resolve(__dirname, '../../.test-artifacts/profile-setup', String(process.pid)); // NEW
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile')); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('Profile setup renderer timed out'); app.exit(1); }, 65000); app.once('will-quit', () => clearTimeout(watchdog)); // NEW

/** All identity data is synthetic; the gate, profile editor, photo editor and styles are production code. */ // NEW
function setup() { // NEW
    const session = { identityId: 'profile-test', generation: 1, username: 'Garden Alice' }, license = { name: 'Alice Gardener' }, listeners = new Set(); // NEW
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 200; const context = canvas.getContext('2d'); context.fillStyle = '#3c784d'; context.fillRect(0, 0, 320, 200); context.fillStyle = '#ffd169'; context.fillRect(120, 0, 40, 200); // NEW
    const photo = canvas.toDataURL('image/png'); window.profileDraft = { avatar: { version: '1', dataUrl: photo, editing: { sourceDataUrl: photo, shape: 'rounded', centerX: .5, centerY: .5, zoom: 1 } } }; window.profileSaved = false; window.failProfileSave = false; // NEW
    window.trellisIdentity = { getStartupState: async () => ({ session, licenseStatus: 'accepted', license, profileRequired: !profileSaved }), getSession: async () => session, getProfile: async () => ({ profile: profileDraft }), saveProfile: async input => { if (failProfileSave) throw Error('Injected disk failure'); profileDraft = input.profile; profileSaved = true; return { profile: profileDraft }; }, onStatus: listener => { listeners.add(listener); return () => listeners.delete(listener); }, onLocked() {} }; // NEW
    window.trellisGardenLibrary = { list: async () => ({ gardens: [] }), listLocal: async () => ({ gardens: [] }) }; // NEW
    window.electron = { request(input, done) { if (input.action === 'getTrellisSplashBackground') done('trellis-garden-sunrise.png'); }, registerMsgListener() {} }; // NEW
    const actions = new Map(); window.profileUi = { container: document.getElementById('editor'), actions: { get: id => actions.get(id), addAction(id, funct) { const action = { funct }; actions.set(id, action); return action; } }, menus: { get: () => null }, editor: { graph: {}, addListener() {} }, getCurrentFile: () => null, showSplash() {}, checkDrafts() {}, fileLoaded() {}, hideDialog() {} }; // NEW
    TrellisGardenHome.install(profileUi); void TrellisIdentityGate.ensure(profileUi); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: true } }), run = code => win.webContents.executeJavaScript(code); // NEW
    async function until(expression) { const deadline = Date.now() + 5000; while (!await run(expression)) { if (Date.now() > deadline) throw Error('Timed out: ' + expression); await new Promise(resolve => setTimeout(resolve, 20)); } } // NEW
    async function capture(name) { await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); fs.writeFileSync(path.join(output, name + '.png'), (await captureHiddenFrame(win.webContents)).toPNG()); }
    async function openCrop() { await run("document.querySelector('.trellis-avatar-edit').click();void 0"); await until("(()=>{const draft=document.querySelector('.trellis-avatar-control').trellisAvatarEdit;return !!draft?.image&&!draft.loading;})()"); } // CHANGE: capture the usable editor after image decoding and shape selection finish.
    /** Compare computed geometry and typography rather than checking CSS declarations in isolation. */ // NEW
    async function geometry() { return run(`(()=>{const size=node=>{const r=node.getBoundingClientRect(),s=getComputedStyle(node);return [Math.round(r.width*100)/100,Math.round(r.height*100)/100,s.fontSize,s.padding,s.minHeight]};return {photo:size(document.querySelector('.trellis-avatar-control')),handles:[...document.querySelectorAll('.trellis-avatar-handle')].map(size),shapes:[...document.querySelectorAll('[data-avatar-shape]')].map(size),actions:[...document.querySelectorAll('[data-avatar-action]')].map(size)};})()`); } // CHANGE: ignore compositor floating-point noise below one hundredth of a CSS pixel.
    try { // NEW
        const html = path.join(output, 'profile.html'); fs.writeFileSync(html, '<!doctype html><html><head><base href="' + pathToFileURL(webapp + path.sep).href + '"><link rel="stylesheet" href="styles/grapheditor.css"><link rel="stylesheet" href="styles/trellis-splash.css"></head><body class="geEditor geClassic"><main id="editor"></main></body></html>'); await win.loadFile(html); // NEW
        for (const name of ['trellis-project-location.js', 'trellis-splash.js', 'trellis-personal-profile.js', 'trellis-profile-ui.js', 'trellis-garden-home.js', 'trellis-identity-gate.js']) await run(fs.readFileSync(path.join(webapp, 'js', name), 'utf8')); // NEW
        await run('(' + setup.toString() + ')()'); await until('!!document.querySelector("[data-profile-name=username]")'); await run('profileUi.__trellisIdentityGate.chrome.trellisSplashVisualReady'); // NEW
        assert.equal(await run('TrellisIdentityGate.isReady(profileUi)'), false); assert.equal(await run('[...document.querySelectorAll("button")].some(button=>button.textContent==="Skip")'), false); // NEW
        const expected = {}; // NEW
        const baseDensity = await run('devicePixelRatio');
        async function resize(width, height, zoom) {
            win.setContentSize(width, height);
            win.webContents.setZoomFactor(zoom);
            // Electron can acknowledge zoom before the renderer lays out the crop controls.
            await until(`Math.abs(devicePixelRatio - ${baseDensity * zoom}) < 0.001 && Math.abs(innerWidth - ${width / zoom}) <= 1`);
        }
        for (const [width, height, zoom] of [[1280, 900, 1], [360, 640, 1], [1280, 900, 1.5]]) { // NEW
            await resize(width, height, zoom); await openCrop(); await capture('signup-' + width + '-' + zoom);
            const metrics = await geometry(); metrics.shapeStyle = await run("(()=>{const n=document.querySelector('[data-avatar-shape]'),s=getComputedStyle(n),i=n.firstChild.getBoundingClientRect();return [s.borderWidth,s.lineHeight,s.boxSizing,i.width,i.height]})()"); assert.deepEqual(metrics.photo.slice(0, 2), [58, 58]); assert.ok(metrics.handles.every(handle => handle[0] === 12 && handle[1] === 12), 'corner handles retain 12px geometry inside signup'); expected[width + '-' + zoom] = metrics; // CHANGE
            assert.equal(await run("(()=>{const form=document.querySelector('.trellis-profile-form'),panel=document.querySelector('.trellis-identity-gate-panel');return form.scrollWidth<=form.clientWidth+1&&panel.scrollWidth<=panel.clientWidth+1;})()"), true); // NEW
            await run("document.querySelector('[data-avatar-shape=circle]').click();document.querySelector('[data-avatar-action=cancel]').click();void 0"); assert.equal(await run("document.querySelector('.trellis-avatar-control').dataset.shape"), 'rounded'); // NEW
        } // NEW
        await resize(1280, 900, 1); await openCrop();
        const photoRect = await run("(()=>{const r=document.querySelector('.trellis-avatar-control').getBoundingClientRect();return{x:r.x,y:r.y};})()"); // NEW
        await run("window.cropBefore=document.querySelector('.trellis-avatar-control').trellisAvatarEdit.centerX;void 0"); // NEW
        win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(photoRect.x + 28), y: Math.round(photoRect.y + 28), button: 'left', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(photoRect.x + 36), y: Math.round(photoRect.y + 28), button: 'left' }); win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(photoRect.x + 36), y: Math.round(photoRect.y + 28), button: 'left', clickCount: 1 }); // NEW
        await until("document.querySelector('.trellis-avatar-control').trellisAvatarEdit.centerX!==cropBefore"); // NEW
        const handle = await run("(()=>{const r=document.querySelector('[data-avatar-corner=se]').getBoundingClientRect();return{x:r.x+6,y:r.y+6};})()"); // NEW
        win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(handle.x), y: Math.round(handle.y), button: 'left', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(handle.x + 10), y: Math.round(handle.y + 10), button: 'left' }); win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(handle.x + 10), y: Math.round(handle.y + 10), button: 'left', clickCount: 1 }); // CHANGE: expanding the photo increases zoom through the existing corner-drag mechanic.
        await until("document.querySelector('.trellis-avatar-control').trellisAvatarEdit.zoom>1"); // NEW
        await run("document.querySelector('[data-avatar-shape=hexagon]').click();document.querySelector('[data-avatar-action=save]').click();void 0"); await until("!document.querySelector('.trellis-avatar-editor')"); // NEW
        await run("document.querySelector('[data-profile-name=nickname]').click();document.querySelector('[data-profile-field=displayName]').value='Garden friend';window.failProfileSave=true;[...document.querySelectorAll('button')].find(button=>button.textContent==='Save profile').click();void 0"); await until("document.body.textContent.includes('Injected disk failure')"); assert.equal(await run("document.querySelector('.trellis-avatar-control').dataset.shape"), 'hexagon'); assert.equal(await run("document.querySelector('[data-profile-field=displayName]').value"), 'Garden friend'); // NEW
        await capture('signup-save-error'); await run("window.failProfileSave=false;[...document.querySelectorAll('button')].find(button=>button.textContent==='Save profile').click();void 0"); await until('TrellisIdentityGate.isReady(profileUi)'); // NEW
        await run("window.settingsHost=document.createElement('main');settingsHost.className='trellis-surfaces';settingsHost.dataset.trellisSurfaceTheme='parchment';settingsHost.style.cssText='box-sizing:border-box;width:min(520px,100vw);height:100vh;overflow:auto;padding:20px;font:14px Arial;background:#fbf8ed';document.body.append(settingsHost);window.cleanSettings=TrellisProfileUI.mountSettings(settingsHost);void 0"); await until('!!document.querySelector("[data-profile-name=nickname]")'); // CHANGE: compare the same surface theme used by the signup gate.
        assert.equal(await run("document.querySelector('[data-profile-field=displayName]').value"), 'Garden friend'); // NEW
        for (const [width, height, zoom] of [[1280, 900, 1], [360, 640, 1], [1280, 900, 1.5]]) { // NEW
            await resize(width, height, zoom); await openCrop(); await capture('settings-' + width + '-' + zoom); const metrics = await geometry(), signup = expected[width + '-' + zoom];
            assert.deepEqual(metrics.photo, signup.photo); assert.deepEqual(metrics.handles, signup.handles); const shapeStyle = await run("(()=>{const n=document.querySelector('[data-avatar-shape]'),s=getComputedStyle(n),i=n.firstChild.getBoundingClientRect();return [s.borderWidth,s.lineHeight,s.boxSizing,i.width,i.height]})()"); assert.deepEqual(metrics.shapes, signup.shapes, JSON.stringify({ viewport: [width, height, zoom], signup: signup.shapeStyle, settings: shapeStyle })); assert.deepEqual(metrics.actions.map(action => action.slice(1)), signup.actions.map(action => action.slice(1)), 'crop button height and styling match regardless of host width'); // CHANGE
            await run("document.querySelector('[data-avatar-action=cancel]').click();void 0"); // NEW
        } // NEW
        await run('cleanSettings();void 0'); console.log('IDENTITY_PROFILE_OK ' + output); win.destroy(); app.exit(0); // NEW
    } catch (error) {
        console.error(error.stack || error);
        try { await capture('failure'); } catch (captureError) { console.error(captureError.message); }
        win.destroy(); app.exit(1);
    }
}).catch(error => { console.error(error); app.exit(1); }); // NEW
