/** Production main/renderer inside a strictly owned disposable profile; control is parent-only IPC. */ // NEW
const fs = require('node:fs'), path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, dialog, ipcMain } = require('electron'); // NEW
const { createFixtureQuit } = require('./electron-shutdown.cjs'); // NEW
const quit = createFixtureQuit(app, dialog), source = path.resolve(__dirname, '../..'), profile = path.resolve(process.env.TRELLIS_LOCAL_PROFILE || ''); // NEW
if (typeof process.send !== 'function' || !/^win-[a-f0-9]{12}$/.test(path.basename(profile)) || !/^run-[a-f0-9]{24}$/.test(path.basename(path.dirname(profile))) || path.dirname(path.dirname(profile)) !== path.join(source, '.test-artifacts/hosted-local')) throw Error('Use an owned local qualification profile and parent IPC channel.'); // NEW
for (const name of ['app-data/draw.io', 'documents', 'session']) fs.mkdirSync(path.join(profile, name), { recursive: true }); // NEW
app.setPath('appData', path.join(profile, 'app-data')); app.setPath('userData', path.join(profile, 'app-data/draw.io')); app.setPath('documents', path.join(profile, 'documents')); app.setPath('sessionData', path.join(profile, 'session')); // NEW
app.disableHardwareAcceleration(); app.setAsDefaultProtocolClient = () => false; // NEW: test links without replacing the user's installed URI association.
let window, stopping = false; const readyWindows = new Set(); // NEW
ipcMain.on('app-load-finished', event => { if (event.senderFrame === event.sender.mainFrame) readyWindows.add(event.sender.id); }); // NEW
app.on('browser-window-created', (_event, value) => { if (!window || window.isDestroyed()) window = value; value.webContents.setBackgroundThrottling(false); }); // NEW
process.on('message', async input => { // NEW
    try { // NEW
        if (input.operation === 'quit') { stopping = true; quit(); return; } // NEW
        if (input.operation === 'ready') { process.send({ id: input.id, value: !!window && !window.isDestroyed() && readyWindows.has(window.webContents.id) && !window.webContents.isLoadingMainFrame() }); return; } // NEW
        if (input.operation === 'environment') { process.send({ id: input.id, value: { versions: process.versions, appVersion: app.getVersion(), platform: process.platform, arch: process.arch } }); return; } // NEW
        if (!window || window.isDestroyed()) throw Error('Production window is not available.'); // NEW
        if (input.operation === 'screenshot') { process.send({ id: input.id, value: (await window.webContents.capturePage()).toPNG().toString('base64') }); return; } // NEW
        if (input.operation !== 'evaluate' || typeof input.expression !== 'string') throw Error('Unsupported fixture command.'); // NEW
        process.send({ id: input.id, value: await window.webContents.executeJavaScript(input.expression, true) }); // NEW
    } catch (error) { process.send?.({ id: input.id, error: error.message }); } // NEW
}); // NEW
process.on('disconnect', () => { if (!stopping) quit(1); }); // NEW
process.on('uncaughtException', error => { process.send?.({ fatal: error.message }); quit(1); }); // NEW
process.on('unhandledRejection', error => { process.send?.({ fatal: error.message || String(error) }); quit(1); }); // NEW
import(pathToFileURL(path.join(source, 'src/main/trellis-main.js')).href).catch(error => { process.send?.({ fatal: error.message }); quit(1); }); // NEW
