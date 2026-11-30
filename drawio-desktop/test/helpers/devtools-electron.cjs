/** Test the production gate and CSP without opening an editor profile or a visible window. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const http = require('node:http'); // NEW
const { app, BrowserWindow, session } = require('electron'); // NEW
const { installDesktopRequestPolicy } = require('./desktop-request-policy.cjs'); // NEW

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-devtools-')); // NEW
app.setPath('userData', path.join(directory, 'profile')); // NEW
app.disableHardwareAcceleration(); // NEW
app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.on('window-all-closed', () => {}); // NEW: explicit teardown owns the fixture's exit code.

let window, server, requestGate; // NEW
const decisions = [], failures = [], networkRequests = []; // NEW
const bundledPage = 'devtools://devtools/bundled/devtools_app.html'; // NEW
const deadline = setTimeout(() => { console.error('DevTools fixture timed out'); app.exit(1); }, 55000); // NEW

/** Bound every native event wait and detach its listener when the operation fails. */ // NEW
async function waitForEvent(contents, event, action) { // NEW
    await new Promise((resolve, reject) => { // NEW
        const listener = () => { clearTimeout(timer); resolve(); }; // NEW
        const timer = setTimeout(() => { // NEW
            contents.removeListener(event, listener); // NEW
            reject(new Error('Timed out waiting for ' + event)); // NEW
        }, 10000); // NEW
        contents.once(event, listener); // NEW
        try { action(); } catch (error) { // NEW
            clearTimeout(timer); // NEW
            contents.removeListener(event, listener); // NEW
            reject(error); // NEW
        } // NEW
    }); // NEW
} // NEW

/** The frontend initializes its inspected-target models after devtools-opened. */ // NEW
async function waitForFrontend(contents, expression) { // NEW
    const expires = Date.now() + 10000; // NEW
    while (Date.now() < expires) { // NEW
        const result = await contents.executeJavaScript(expression); // NEW
        if (result) return result; // NEW
        await new Promise(resolve => setTimeout(resolve, 50)); // NEW
    } // NEW
    throw new Error('DevTools frontend did not become ready: ' + expression); // NEW
} // NEW

/** Invoke the captured production callback to cover identities Chromium will not send. */ // NEW
async function expectDenied(name, url, contents, resourceType = 'mainFrame') { // NEW
    const decision = await new Promise(resolve => requestGate({ // NEW
        url, webContents: contents, resourceType // NEW
    }, resolve)); // NEW
    assert.equal(decision.cancel, true, name); // NEW
} // NEW

/** Evaluate through DevTools' inspected execution context, then inspect a fixture element. */ // NEW
async function exerciseFrontend() { // NEW
    const frontend = window.webContents.devToolsWebContents; // NEW
    assert.ok(frontend && !frontend.isDestroyed(), 'Native DevTools contents are missing'); // NEW
    assert.equal(frontend.getType(), 'remote'); // NEW
    await waitForFrontend(frontend, `(async () => { // NEW
        const SDK = await import('./core/sdk/sdk.js'); // NEW
        const target = SDK.TargetManager.TargetManager.instance().primaryPageTarget(); // NEW
        const context = target?.model(SDK.RuntimeModel.RuntimeModel)?.executionContexts().find(item => item.isDefault); // NEW
        return !!context; // NEW
    })()`); // NEW
    const value = await frontend.executeJavaScript(`(async () => { // NEW
        const SDK = await import('./core/sdk/sdk.js'); // NEW
        const target = SDK.TargetManager.TargetManager.instance().primaryPageTarget(); // NEW
        const context = target.model(SDK.RuntimeModel.RuntimeModel).executionContexts().find(item => item.isDefault); // NEW
        const result = await context.evaluate({ expression: '6 * 7', objectGroup: 'console', includeCommandLineAPI: true, silent: false, returnByValue: true, generatePreview: false }, false, false); // NEW
        return result.object?.value; // NEW
    })()`); // NEW
    assert.equal(value, 42, 'DevTools could not evaluate in the inspected page'); // NEW
    const point = await window.webContents.executeJavaScript(`(() => { // NEW
        const bounds = document.getElementById('devtools-fixture').getBoundingClientRect(); // NEW
        return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) }; // NEW
    })()`); // NEW
    window.webContents.inspectElement(point.x, point.y); // NEW
    await waitForFrontend(frontend, `(async () => { // NEW
        const SDK = await import('./core/sdk/sdk.js'); // NEW
        const UI = await import('./ui/legacy/legacy.js'); // NEW
        const node = UI.Context.Context.instance().flavor(SDK.DOMModel.DOMNode); // NEW
        return node?.getAttribute('id') === 'devtools-fixture'; // NEW
    })()`); // NEW
    return frontend; // NEW
} // NEW

/** Close the frontend before its owner so Chromium can finish debugger teardown. */ // NEW
async function cleanup(code) { // NEW
    try { // NEW
        if (window && !window.isDestroyed()) { // NEW
            if (window.webContents.isDevToolsOpened()) { // NEW
                await waitForEvent(window.webContents, 'devtools-closed', () => window.webContents.closeDevTools()); // NEW
            } // NEW
            window.destroy(); // NEW
        } // NEW
        if (server?.listening) await new Promise(resolve => server.close(resolve)); // NEW
    } catch (error) { console.error(error.stack); code = 1; } // NEW
    clearTimeout(deadline); // NEW
    setImmediate(() => app.exit(code)); // NEW
} // NEW

app.whenReady().then(async () => { // NEW
    try { // NEW
        const adapter = { // NEW
            onHeadersReceived: listener => session.defaultSession.webRequest.onHeadersReceived(listener), // NEW
            onBeforeRequest(filter, listener) { // NEW
                requestGate = listener; // NEW
                session.defaultSession.webRequest.onBeforeRequest(filter, listener); // NEW
            } // NEW
        }; // NEW
        await installDesktopRequestPolicy(adapter, { // NEW
            app, codeDir: directory, // NEW
            onDecision(details, decision) { // NEW
                decisions.push({ url: details.url, type: details.resourceType, cancelled: !!decision.cancel }); // NEW
            } // NEW
        }); // NEW
        session.defaultSession.webRequest.onErrorOccurred(details => failures.push({ url: details.url, error: details.error })); // NEW
        server = http.createServer((request, response) => { networkRequests.push(request.url); response.end('unexpected request'); }); // NEW
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); // NEW
        const networkURL = 'http://127.0.0.1:' + server.address().port + '/blocked'; // NEW
        const document = path.join(directory, 'fixture.html'); // NEW
        fs.writeFileSync(document, '<!doctype html><title>DevTools fixture</title><body><button id="devtools-fixture">Inspect this fixture</button></body>'); // NEW
        window = new BrowserWindow({ // NEW
            show: false, width: 800, height: 600, // NEW
            webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } // NEW
        }); // NEW
        await window.loadFile(document); // NEW
        await waitForEvent(window.webContents, 'devtools-opened', () => window.webContents.openDevTools({ mode: 'right', activate: false })); // NEW
        const firstFrontend = await exerciseFrontend(); // NEW
        for (const [name, url, contents, resourceType] of [ // NEW
            ['editor origin', bundledPage, window.webContents], // NEW
            ['missing identity', bundledPage, undefined], // NEW
            ['editor theme', 'devtools://theme/colors.css?sets=ui,chrome', window.webContents, 'stylesheet'], // NEW
            ['other theme', 'devtools://theme/other.css', firstFrontend, 'stylesheet'], // NEW
            ['theme lookalike', 'devtools://theme/colors.css.invalid', firstFrontend, 'stylesheet'], // NEW
            ['theme script', 'devtools://theme/colors.css', firstFrontend, 'script'], // NEW
            ['other host', 'devtools://other/bundled/devtools_app.html', firstFrontend], // NEW
            ['lookalike host', 'devtools://devtools.invalid/bundled/devtools_app.html', firstFrontend], // NEW
            ['non-bundled path', 'devtools://devtools/remote/devtools_app.html', firstFrontend], // NEW
            ['DevTools HTTP', networkURL, firstFrontend], // NEW
            ['DevTools HTTPS', 'https://example.invalid/blocked', firstFrontend], // NEW
            ['editor network', networkURL, window.webContents], // NEW
            ['DevTools media', bundledPage, firstFrontend, 'media'] // NEW
        ]) await expectDenied(name, url, contents, resourceType); // NEW
        const blockedFetch = await firstFrontend.executeJavaScript('fetch(' + JSON.stringify(networkURL) + ').then(() => false, () => true)'); // NEW
        assert.equal(blockedFetch, true, 'DevTools network request unexpectedly succeeded'); // NEW
        await waitForEvent(window.webContents, 'devtools-closed', () => window.webContents.closeDevTools()); // NEW
        assert.equal(firstFrontend.isDestroyed(), true, 'Closed DevTools retained its native identity'); // NEW
        await expectDenied('destroyed identity', bundledPage, firstFrontend); // NEW
        await waitForEvent(window.webContents, 'devtools-opened', () => window.webContents.openDevTools({ mode: 'right', activate: false })); // NEW
        await exerciseFrontend(); // NEW
        assert.ok(decisions.filter(item => item.url.startsWith(bundledPage) && item.type === 'mainFrame' && !item.cancelled).length >= 2, 'Initial or reopened DevTools page did not pass the production gate'); // NEW
        assert.ok(decisions.some(item => item.url.startsWith('devtools://theme/colors.css?') && item.type === 'stylesheet' && !item.cancelled), 'DevTools theme stylesheet did not pass the production gate'); // NEW
        assert.deepEqual(failures.filter(item => item.url.startsWith('devtools://')), [], 'Internal DevTools resource failed'); // NEW
        assert.equal(networkRequests.length, 0, 'Network restriction was weakened'); // NEW
        const preferences = window.webContents.getLastWebPreferences(); // NEW
        assert.equal(preferences.sandbox, true); // NEW
        assert.equal(preferences.contextIsolation, true); // NEW
        console.log(JSON.stringify({ devtools: true, reopened: true, consoleValue: 42, inspectedDOM: true, remoteRequests: networkRequests.length })); // NEW
        await cleanup(0); // NEW
    } catch (error) { console.error(error.stack); await cleanup(1); } // NEW
}); // NEW
