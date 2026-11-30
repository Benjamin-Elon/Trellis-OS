/** Exercise the shipped narration assets under the desktop request policy, loose and in ASAR. */ // CHANGE
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const asar = require('@electron/asar'); // NEW
const { app, BrowserWindow, session } = require('electron'); // NEW
const { installDesktopRequestPolicy } = require('./desktop-request-policy.cjs'); // NEW
const { observeNarrationScript } = require('./narration-media-probe.cjs'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'); // NEW
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-narration-native-'))); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW

async function verifyBlockedMedia(run, shortFile, pluginsDir, outside, decisions) { // NEW
    const sample = path.join(webapp, 'audio/narration', shortFile); // NEW
    const pluginMedia = path.join(pluginsDir, 'clip-0002.mp3'); // NEW
    fs.mkdirSync(pluginsDir, { recursive: true }); // NEW
    fs.copyFileSync(sample, pluginMedia); fs.copyFileSync(sample, outside); // NEW: both controls are valid MP3 files.
    const bytes = fs.readFileSync(sample).toString('base64'); // NEW
    const sources = [pathToFileURL(pluginMedia).href, pathToFileURL(outside).href, 'http://127.0.0.1:1/media.mp3', 'https://example.test/media.mp3']; // NEW
    const results = await run(`(async () => { // NEW
        const bytes = ${JSON.stringify(bytes)}, data = 'data:audio/mpeg;base64,' + bytes; // NEW
        const blob = URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes), byte => byte.charCodeAt(0))], {type:'audio/mpeg'})); // NEW
        const blocked = src => new Promise(resolve => { // NEW
            const audio = new Audio(), timer = setTimeout(() => resolve(false), 3000); // NEW
            audio.onloadedmetadata = () => { clearTimeout(timer); resolve(false); }; // NEW
            audio.onerror = () => { clearTimeout(timer); resolve(true); }; // NEW
            audio.src = src; // NEW
        }); // NEW
        try { return await Promise.all([...${JSON.stringify(sources)}, data, blob].map(blocked)); } // NEW
        finally { URL.revokeObjectURL(blob); } // NEW
    })()`); // NEW
    assert.deepEqual(results, [true, true, true, true, true, true]); // NEW
    for (const url of sources.slice(0, 2)) assert.ok(decisions.some(entry => entry.url === url && entry.cancel), 'valid local media outside the narration directory was rejected'); // NEW
} // NEW

async function playPrompt(run, id, index, transcript) { // CHANGE
    const result = await run(`new Promise(resolve => { // NEW
        const started = performance.now(); // NEW
        const finish = error => { clearTimeout(timer); resolve({ id: ${JSON.stringify(id)}, error, elapsed: performance.now() - started, ...narrationProbe }); }; // NEW
        const timer = setTimeout(() => finish('Playback timed out'), 90000); // CHANGE: allow decoded media to advance on a busy Windows audio test host.
        TrellisNarration.play({ owner: document.getElementById('owner'), text: ${transcript == null ? `TrellisNarrationCatalog.text(${JSON.stringify(id)})` : JSON.stringify(transcript)}, // CHANGE
            onEnd: () => finish(null), onError: error => finish(error.message) }); // NEW
    })`); // NEW
    console.log('Narration playback:', JSON.stringify(result)); // NEW
    assert.equal(result.error, null, JSON.stringify(result)); // NEW
    assert.deepEqual(result.spoken, [], JSON.stringify(result)); // NEW
    assert.equal(result.clips[index]?.status, 'ended', JSON.stringify(result)); // NEW
    assert.ok(result.clips[index].time > 0, JSON.stringify(result)); // NEW
    return { id, elapsed: result.elapsed }; // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    const mediaDecisions = []; // NEW
    const onDecision = ({ url, resourceType }, result) => { if (resourceType === 'media') mediaDecisions.push({ url, cancel: !!result.cancel }); }; // NEW
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: false, contextIsolation: true, backgroundThrottling: false } }); // CHANGE
    const run = code => win.webContents.executeJavaScript(code, true); // NEW
    try { // NEW
        const output = path.join(project, '.test-artifacts'); fs.mkdirSync(output, { recursive: true }); // NEW
        const host = path.join(app.getPath('userData'), 'narration-native-host.html'); // CHANGE
        const scripts = ['js/trellis-quickstart-catalog.js', 'js/trellis-narration-catalog.js', 'audio/narration/manifest.js', 'js/trellis-narration.js'].map(name => '<script src="' + pathToFileURL(path.join(webapp, name)).href + '"></script>').join(''); // NEW
        fs.writeFileSync(host, '<!doctype html><body><section id="owner"></section>' + scripts + '</body>'); // NEW
        const pluginsDir = path.join(app.getPath('userData'), 'plugins'); // NEW
        await installDesktopRequestPolicy(session.defaultSession.webRequest, { app, codeDir: webapp, pluginsDir, fixtureDocument: host, onDecision }); // NEW
        await win.loadURL(pathToFileURL(host).href); // CHANGE
        const shortFile = await run("TrellisNarrationRecordings.clips.find(clip=>clip.text===TrellisNarrationCatalog.text('settings-name')).file"); // NEW
        await verifyBlockedMedia(run, shortFile, pluginsDir, path.join(app.getPath('userData'), 'unrelated.mp3'), mediaDecisions); // NEW
        await run(observeNarrationScript); // NEW
        const played = [await playPrompt(run, 'settings-name', 0), await playPrompt(run, 'confirmThePlanningYearThenUseAdd', 1)]; // CHANGE
        const contextualText = await run("TrellisQuickstartCatalog.sections['equipment'].steps[0].text"); // NEW
        played.push(await playPrompt(run, 'contextual-equipment', 2, contextualText)); // NEW
        const staging = fs.mkdtempSync(path.join(output, 'narration-asar-')); // NEW
        const oathFile = await run("TrellisNarrationRecordings.clips.find(clip=>clip.text===TrellisNarrationCatalog.text('oath')).file"); // NEW
        const contextualFile = await run("TrellisNarrationRecordings.clips.find(clip=>clip.text===TrellisQuickstartCatalog.sections['equipment'].steps[0].text).file"); // NEW
        for (const name of ['js/trellis-quickstart-catalog.js', 'audio/narration/' + contextualFile, 'js/trellis-narration-catalog.js', 'js/trellis-narration.js', 'audio/narration/manifest.js', 'audio/narration/' + shortFile, 'audio/narration/' + oathFile]) { // CHANGE
            const destination = path.join(staging, name); fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.copyFileSync(path.join(webapp, name), destination); // NEW
        } // NEW
        fs.writeFileSync(path.join(staging, 'index.html'), '<!doctype html><body><section id="owner"></section><script src="js/trellis-quickstart-catalog.js"></script><script src="js/trellis-narration-catalog.js"></script><script src="audio/narration/manifest.js"></script><script src="js/trellis-narration.js"></script></body>'); // NEW
        const archive = path.join(output, 'narration-fixture.asar'); await asar.createPackage(staging, archive); // NEW
        await installDesktopRequestPolicy(session.defaultSession.webRequest, { app, codeDir: archive, pluginsDir, onDecision }); // NEW
        await win.loadURL(pathToFileURL(path.join(archive, 'index.html')).href); // CHANGE
        await run(observeNarrationScript); // NEW
        const packaged = [await playPrompt(run, 'settings-name', 0), await playPrompt(run, 'oath', 1), await playPrompt(run, 'contextual-equipment', 2, contextualText)]; // CHANGE
        assert.ok(mediaDecisions.every(entry => !/^https?:/i.test(entry.url) || entry.cancel)); // NEW
        fs.writeFileSync(path.join(output, 'narration-electron.json'), JSON.stringify({ played, packaged, mediaDecisions }, null, 2)); // CHANGE
        console.log('Offline narration checks passed: ' + JSON.stringify(played)); // NEW
    } finally { win.destroy(); } // NEW
    app.quit(); // NEW
}).catch(error => { console.error(error.stack || error); app.exit(1); }); // NEW
