/** Disposable, network-isolated rendering process. The parent owns accepted input and durable commit. */ // NEW
require('./trellis-asset-scheme.cjs'); // NEW
const { app, BrowserWindow, ipcMain } = require('electron'); // CHANGE
const path = require('node:path'); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=256'); // NEW
app.commandLine.appendSwitch('renderer-process-limit', '1'); // NEW
let window, complete = false; // CHANGE
app.setPath('userData', process.env.TRELLIS_FIELD_WORKER_PROFILE); // NEW: the parent removes this private temporary directory after confirmed exit.
async function finish(result) { // NEW
    if (complete) return; complete = true;
    // CHANGE: large results may still be buffered when Electron exits. Flush before destroying the last window.
    if (!process.connected) return app.exit(1);
    const failure = await new Promise(resolve => process.send({ result }, resolve));
    if (failure) return app.exit(1);
    if (window && !window.isDestroyed()) window.destroy(); // NEW
    await app.quit(); // NEW
} // NEW
app.on('window-all-closed', () => app.quit()); // NEW
process.on('disconnect', () => { if (window && !window.isDestroyed()) window.destroy(); app.exit(1); }); // NEW
process.once('message', async job => { // NEW
    try { // NEW
        await app.whenReady(); // CHANGE
        const web = path.resolve(__dirname, '../../drawio/src/main/webapp'), context = { identityId: job.identityId, workerId: job.workerId, diagramId: job.diagramId, deviceId: job.deviceId, generation: 1 }; // NEW
        window = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { preload: path.join(__dirname, 'trellis-field-worker-preload.cjs'), additionalArguments: ['--field-context=' + encodeURIComponent(JSON.stringify(context))], contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } }); // NEW
        const contents = window.webContents, partition = contents.session; // NEW
        partition.protocol.handle('trellis-asset', request => { // NEW
            const location = new URL(request.url), asset = location.hostname === job.acceptedHash && job.assets?.[location.pathname.slice(1)]; // NEW
            return asset ? new Response(Buffer.from(asset.base64, 'base64'), { headers: { 'Content-Type': asset.mime, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } }) : new Response(null, { status: 404 }); // NEW
        }); // NEW
        partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false)); // NEW
        partition.webRequest.onBeforeRequest((details, callback) => { // NEW
            try { const location = new URL(details.url), local = location.protocol === 'file:' && path.relative(web, require('node:url').fileURLToPath(location)); callback({ cancel: location.protocol === 'file:' ? local.startsWith('..') || path.isAbsolute(local) : !['data:', 'blob:', 'about:', 'trellis-asset:'].includes(location.protocol) }); } catch (_) { callback({ cancel: true }); } // CHANGE
        }); // NEW
        contents.on('preload-error', () => finish({ error: 'The Field worker could not initialize its isolated interface.' }));
        contents.setWindowOpenHandler(() => ({ action: 'deny' })); contents.on('will-navigate', event => event.preventDefault()); // NEW
        contents.on('render-process-gone', (_event, details) => finish({ error: 'Field renderer stopped unexpectedly: ' + details.reason + ' (' + details.exitCode + ').' })); // CHANGE
        ipcMain.handle('field-job', event => { if (event.sender !== contents || event.senderFrame !== contents.mainFrame) throw Error('Invalid worker caller.'); return job; }); // NEW
        ipcMain.handle('field-result', (event, value) => { if (event.sender !== contents || event.senderFrame !== contents.mainFrame) throw Error('Invalid worker caller.'); setImmediate(() => finish(value)); return { ok: true }; }); // NEW
        await window.loadFile(path.join(web, 'index.html'), { query: { offline: '1', local: '1', splash: '0', tr: '0', od: '0', gapi: '0', db: '0' } }); // NEW
    } catch (error) { await finish({ error: error.message }); } // NEW
}); // NEW
process.send?.({ ready: true }); // NEW
