/** Render actual startup markup/styles and execute the source or shipped handoff in disposable Chromium windows. */ // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const profile = path.resolve(process.env.TRELLIS_STARTUP_SPLASH_PROFILE || ''), webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('trellis-startup-splash-')) throw Error('A disposable startup splash profile is required.'); // NEW
app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const output = path.resolve(__dirname, '../../test-results/startup-splash'); fs.mkdirSync(output, { recursive: true }); // NEW
const source = fs.readFileSync(path.join(webapp, 'js/trellis-splash.js'), 'utf8'), markup = fs.readFileSync(path.join(webapp, 'index.html'), 'utf8'); // NEW
const initializer = fs.readFileSync(path.join(webapp, 'js/main.js'), 'utf8').split(/\r?\n/).find(line => line.includes('TrellisStartupSplash.init()')); assert.ok(initializer); // NEW
const pause = ms => new Promise(resolve => setTimeout(resolve, ms)); // NEW
let server, window; // NEW

/** Inline existing styles so the same document can be checked over file and HTTP without bundling the application. */ // NEW
function fixtureHtml(bundle, delay, browser) { // NEW
    let html = markup.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*href="([^"]+\.css)"[^>]*>/g, (tag, relative) => // NEW
        '<style ' + (tag.match(/media="[^"]+"/) || [''])[0] + '>' + fs.readFileSync(path.join(webapp, relative), 'utf8') + '</style>'); // NEW
    let handoff = 'window.TrellisStartupSplash.ready(document.getElementById("geInfo"), this);'; // NEW
    if (bundle) { // NEW
        const code = fs.readFileSync(path.join(webapp, 'js', bundle), 'utf8'); // NEW
        const match = code.match(/(\w+)=document\.getElementById\("geInfo"\);\s*null!=\1&&\(window\.TrellisStartupSplash\?window\.TrellisStartupSplash\.ready\(\1,this\):\1\.parentNode\.removeChild\(\1\)\);/); // NEW
        assert.ok(match, bundle + ' must contain the shipped handoff'); handoff = 'var ' + match[1] + ';' + match[0]; // NEW
    } // NEW
    const boot = ` // NEW
        window.fixtureBeats = 0; window.fixtureClicks = 0; window.fixtureKeys = 0; // NEW
        window.fixtureStarted = performance.now(); // NEW
        ${initializer} // NEW: execute the same external initialization statement as main.js.
        requestAnimationFrame(() => { window.fixturePaint = performance.now(); }); // NEW
        new MutationObserver(() => { if (!document.getElementById('geInfo') && !window.fixtureGone) window.fixtureGone = performance.now(); }).observe(document.body, { childList: true }); // NEW
        setInterval(() => window.fixtureBeats++, 25); // NEW
        const overlay = document.createElement('section'); overlay.className = 'trellis-identity-gate'; // NEW
        overlay.innerHTML = '<section class="trellis-identity-gate-panel" tabindex="-1"><h1>Ready for your garden</h1><button id="fixtureContinue">Continue</button></section>'; // NEW
        document.body.append(overlay); document.getElementById('fixtureContinue').focus(); // NEW
        document.getElementById('fixtureContinue').onclick = () => window.fixtureClicks++; document.addEventListener('keydown', () => window.fixtureKeys++); // NEW
        window.fixtureHandoff = function() { window.fixtureReady = performance.now(); (function() { ${handoff} }).call({editor:{graph:{container:overlay}}}); }; // NEW
        if (${delay}) setTimeout(window.fixtureHandoff, ${delay}); // NEW: fast scenarios hand off after screenshot capture so slow capture cannot photograph the next screen.
    `; // NEW
    fs.writeFileSync(path.join(profile, 'fixture-boot.js'), boot); // NEW
    const scripts = browser ? ['/startup-splash.js', '/fixture-boot.js'] : [pathToFileURL(path.join(webapp, 'js/trellis-splash.js')).href, pathToFileURL(path.join(profile, 'fixture-boot.js')).href]; // NEW
    html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="script-src \'self\'">'); // NEW: desktop disallows arbitrary inline startup scripts.
    return html.replace('</body>', scripts.map(url => '<script src="' + url + '"></script>').join('') + '</body>'); // NEW
} // NEW

async function until(check, label) { // NEW
    const deadline = Date.now() + 15000; while (!await check()) { if (Date.now() >= deadline) throw Error(label + ' timed out'); await pause(50); } // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    let servedHtml; server = http.createServer((request, response) => { // NEW
        response.setHeader('Cache-Control', 'no-store'); // NEW
        if (request.url === '/') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(servedHtml); return; } // NEW
        if (request.url === '/startup-splash.js' || request.url === '/fixture-boot.js') { response.setHeader('Content-Type', 'text/javascript; charset=utf-8'); response.end(request.url === '/startup-splash.js' ? source : fs.readFileSync(path.join(profile, 'fixture-boot.js'), 'utf8')); return; } // NEW
        if (request.url === '/images/spin.gif') { response.setHeader('Content-Type', 'image/gif'); response.end(fs.readFileSync(path.join(webapp, 'images/spin.gif'))); return; } // NEW
        response.writeHead(404); response.end(); // NEW
    }); // NEW
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const origin = 'http://127.0.0.1:' + server.address().port; // NEW
    const results = []; // NEW
    for (const scenario of [ // NEW
        { name: 'desktop-production', bundle: 'app.min.js', width: 1920, height: 1080 }, // NEW
        { name: 'browser-source-narrow', browser: true, width: 390, height: 844 }, // NEW
        { name: 'browser-production-hidden', browser: true, bundle: 'app.min.js', hidden: true }, // NEW
        { name: 'integration-slow', browser: true, bundle: 'integrate.min.js', delay: 5000 } // NEW
    ]) { // NEW
        servedHtml = fixtureHtml(scenario.bundle, scenario.delay || 0, scenario.browser); // NEW
        if (!window) window = new BrowserWindow({ show: !scenario.hidden, width: scenario.width || 900, height: scenario.height || 700, useContentSize: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false } }); // NEW: use repository software-rendering fixture settings; production sandboxing is unchanged.
        // A visible test window may be occluded by another app on the build machine.
        window.webContents.setBackgroundThrottling(!!scenario.hidden);
        window.setContentSize(scenario.width || 900, scenario.height || 700); if (scenario.hidden) window.hide(); else window.show(); // NEW: retain an owned window across scenarios so last-window shutdown cannot interrupt navigation.
        const evaluate = async expression => { try { return await window.webContents.executeJavaScript(expression); } catch (error) { throw new Error(scenario.name + ': ' + expression.slice(0, 160), { cause: error }); } }; // NEW
        if (scenario.browser) await window.loadURL(origin); // NEW
        else { const file = path.join(profile, scenario.name + '.html'); fs.writeFileSync(file, servedHtml.replace('<head>', '<head><base href="' + pathToFileURL(webapp + path.sep).href + '">')); await window.loadFile(file); } // NEW
        await until(() => evaluate('window.fixtureBeats > 0'), 'renderer startup'); // NEW
        const covered = await evaluate(`(() => { const info = document.getElementById('geInfo'), button = document.getElementById('fixtureContinue'); button.focus(); button.click(); return { credit: info.querySelector('.trellis-startup-credit').textContent, inert: button.closest('[inert]') !== null, focusBlocked: document.activeElement !== button, clicks: fixtureClicks, top: document.elementFromPoint(100,100)?.closest('#geInfo') !== null, overflow: info.scrollWidth > info.clientWidth }; })()`); // NEW
        assert.match(covered.credit, /draw\.io and Syncthing/); assert.equal(covered.inert, true); assert.equal(covered.focusBlocked, true); assert.equal(covered.clicks, 0); assert.equal(covered.top, true); assert.equal(covered.overflow, false); // NEW
        assert.match(await evaluate(`document.querySelector('#geInfo .trellis-startup-credit + .trellis-startup-credit').textContent`), /Copernicus Sentinel-2, processed by ESA WorldCover/);
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'A' }); window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'A' }); // NEW
        if (!scenario.hidden) {
            let frame;
            await until(async () => {
                try { frame = await window.webContents.capturePage(); }
                catch (error) {
                    if (!/Current display surface not available for capture|UnknownVizError/.test(error.message)) throw error;
                    window.webContents.invalidate();
                    return false;
                }
                return !frame.isEmpty();
            }, scenario.name + ' display surface');
            fs.writeFileSync(path.join(output, scenario.name + '.png'), frame.toPNG());
        }
        if (!scenario.delay) await evaluate('window.fixtureHandoff()'); // NEW
        let returnedAt; if (scenario.hidden) { await pause(3200); returnedAt = Date.now(); window.show(); } // NEW: resuming a throttled browser must not restart the presentation minimum.
        await until(() => evaluate('Boolean(window.fixtureGone)'), 'splash reveal'); // NEW
        const result = await evaluate(`({ started: fixtureStarted, paint: window.fixturePaint || fixtureStarted, gone: fixtureGone, ready: fixtureReady, beats: fixtureBeats, keys: fixtureKeys, focused: document.activeElement === document.getElementById('fixtureContinue') || document.activeElement.classList.contains('trellis-identity-gate-panel'), inert: document.getElementById('fixtureContinue').closest('[inert]') !== null })`); // NEW
        assert.ok(result.gone >= 2990, JSON.stringify(result)); assert.ok(result.gone >= result.ready, JSON.stringify(result)); assert.ok(result.beats >= (scenario.hidden ? 1 : 20), scenario.name + ': initialization must keep running ' + JSON.stringify(result)); assert.equal(result.keys, 0); assert.equal(result.inert, false); assert.equal(result.focused, true); // NEW: a hidden browser retains Chromium's normal timer throttling.
        if (scenario.delay) assert.ok(result.gone - result.ready < 1000, 'slow readiness must not add another minimum'); // NEW
        if (scenario.hidden) { assert.ok(Date.now() - returnedAt < 1500, 'returning to a hidden browser must not add three seconds'); assert.equal(await evaluate('document.getElementById("geInfo") === null'), true); } // NEW
        await evaluate('document.getElementById("fixtureContinue").click()'); assert.equal(await evaluate('fixtureClicks'), 1); // NEW
        results.push({ scenario: scenario.name, elapsedMs: Math.round(result.gone - result.started), initializationBeats: result.beats }); // NEW
    } // NEW
    console.log('TRELLIS_STARTUP_SPLASH_NATIVE_OK:' + JSON.stringify(results)); // NEW
}).then(() => { server.close(); window.destroy(); app.quit(); }).catch(error => { console.error(error.stack || error); server?.close(); app.exit(1); }); // NEW
