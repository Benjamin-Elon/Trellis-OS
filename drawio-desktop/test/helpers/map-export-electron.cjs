/** Use the actual main-process export callback and isolated export3.html renderer. */ // NEW
require('../../src/main/trellis-asset-scheme.cjs'); // NEW
const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron'); // NEW
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict'), zlib = require('node:zlib'); // NEW
const { pathToFileURL } = require('node:url'), { PDFDocument, PDFRawStream, decodePDFRawStream } = require('@cantoo/pdf-lib'); // NEW
const { createFixtureQuit } = require('./electron-shutdown.cjs'); // NEW
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-map-export-')), windows = []; // NEW
for (const name of ['app-data', 'documents', 'profile']) fs.mkdirSync(path.join(directory, name)); // NEW
app.setPath('appData', path.join(directory, 'app-data')); app.setPath('documents', path.join(directory, 'documents')); app.setPath('userData', path.join(directory, 'profile')); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const finish = createFixtureQuit(app, dialog); dialog.showErrorBox = (_title, message) => { throw new Error(message); }; // NEW
app.on('browser-window-created', (_event, win) => { windows.push(win); if (!win.webContents.isOffscreen()) win.hide(); else win.webContents.once('did-finish-load', async () => { try { win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (error) { console.error(error); } }); }); // NEW
process.on('unhandledRejection', error => { console.error(error); clearInterval(stop); finish(1); }); // NEW
const stop = setInterval(() => { if (process.env.TRELLIS_FIXTURE_STOP_FILE && fs.existsSync(process.env.TRELLIS_FIXTURE_STOP_FILE)) finish(1); }, 250); // NEW
app.whenReady().then(async () => { // NEW
    try { // NEW
        console.log('MAP_EXPORT_STAGE: production import'); await import(pathToFileURL(path.resolve(__dirname, '../../src/main/electron.js'))); // NEW
        const owner = windows[0]; assert.ok(owner); if (owner.webContents.isLoading()) await new Promise(resolve => owner.webContents.once('did-finish-load', resolve)); // NEW
        // Inspect the scripts loaded by normal startup. Reinjection can mask path failures
        // and duplicate registration of document listeners.
        const loaded = await owner.webContents.executeJavaScript(`(() => {
            const ids = ['createdChangeMap','gardenSuccession','plantingGroup','gardenEquipment','trellisSyncthing','gardenScheduler'];
            const sources = Array.from(document.scripts, script => script.src);
            return ids.map(id => {
                const url = new URL(App.pluginRegistry[id], document.baseURI).href;
                return { id, count: sources.filter(src => src === url).length };
            });
        })()`);
        for (const { id, count } of loaded) assert.equal(count, 1, id);
        console.log('MAP_PLUGIN_LOADER_RESULT:' + JSON.stringify(loaded));
        const xml = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="map-cell" parent="1" vertex="1" style="fillColor=#ffffff;strokeColor=#123456;strokeWidth=1;"><mxGeometry x="10" y="10" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel>'; // NEW
        const extras = JSON.stringify({ globalVars: { __trellisChangeMapProjection: { '': [{ id: 'map-cell', style: { strokeColor: '#00ff00', strokeWidth: 6, dashed: 0, strokeOpacity: 100 } }] } } }); // NEW
        const output = path.resolve(__dirname, '../../.test-artifacts/regression-repairs/native-export'); fs.mkdirSync(output, { recursive: true }); // NEW
        for (const format of ['svg', 'pdf', 'png']) { // NEW
            console.log('MAP_EXPORT_STAGE: ' + format); // NEW
            const args = { format, xml, scale: 1, border: 8, embedXml: format === 'png' ? '0' : '1', extras }; // NEW
            const data = await new Promise((resolve, reject) => { const event = { sender: owner.webContents, senderFrame: owner.webContents.mainFrame, reply(channel, value) { if (channel === 'export-success') { event.finalize?.(); resolve(value); } else if (channel === 'export-error') reject(new Error(JSON.stringify(value))); } }; ipcMain.emit('export', event, args, true); }); // NEW
            fs.writeFileSync(path.join(output, 'map.' + format), typeof data === 'string' ? data : Buffer.from(data)); assert.equal(args.xml, xml); // NEW
            if (format === 'svg') { // NEW
                assert.match(data, /stroke="#00ff00"/i); // NEW
                const embedded = await owner.webContents.executeJavaScript('new DOMParser().parseFromString(' + JSON.stringify(data) + ',"image/svg+xml").documentElement.getAttribute("content")'); // NEW
                assert.match(embedded, /strokeColor=#123456/); assert.doesNotMatch(embedded, /strokeColor=#00ff00/); // NEW
            } // NEW
            if (format === 'png') { // NEW
                const bitmap = nativeImage.createFromBuffer(Buffer.from(data)).toBitmap(); let green = 0; // NEW
                for (let i = 0; i < bitmap.length; i += 4) if (bitmap[i] < 20 && bitmap[i + 1] > 230 && bitmap[i + 2] < 20 && bitmap[i + 3] > 230) green++; // NEW
                assert.ok(green > 100, 'PNG must render projected green strokes'); let embedded; // NEW
                args.embedXml = '1'; // NEW: verify canonical metadata separately from the existing editable-PNG container defect.
                const editable = await new Promise((resolve, reject) => { const event = { sender: owner.webContents, senderFrame: owner.webContents.mainFrame, reply(channel, value) { if (channel === 'export-success') { event.finalize?.(); resolve(value); } else if (channel === 'export-error') reject(new Error(JSON.stringify(value))); } }; ipcMain.emit('export', event, args, true); }); // NEW
                const buffer = Buffer.from(editable); fs.writeFileSync(path.join(output, 'map-editable.png'), buffer); // NEW
                for (let offset = 8; offset < buffer.length;) { const length = buffer.readUInt32BE(offset), kind = buffer.toString('ascii', offset + 4, offset + 8), chunk = buffer.subarray(offset + 8, offset + 8 + length); if (kind === 'zTXt' && chunk.toString('ascii', 0, 12) === 'mxGraphModel') { const zero = chunk.indexOf(0); embedded = decodeURIComponent(zlib.inflateRawSync(chunk.subarray(zero + 2)).toString()); } offset += length + 12; } // NEW
                assert.equal(embedded, xml); // NEW
                if (process.env.TRELLIS_MAP_BASELINE_PROBE === '1') { // NEW: diagnose the inherited container defect without asserting that broken behavior should persist.
                    args.extras = '{}'; // NEW
                    const baseline = await new Promise((resolve, reject) => { const event = { sender: owner.webContents, senderFrame: owner.webContents.mainFrame, reply(channel, value) { if (channel === 'export-success') { event.finalize?.(); resolve(value); } else if (channel === 'export-error') reject(new Error(JSON.stringify(value))); } }; ipcMain.emit('export', event, args, true); }); // NEW
                    const bytes = Buffer.from(baseline); fs.writeFileSync(path.join(output, 'baseline-editable.png'), bytes); console.log('PNG_BASELINE_PROBE: ' + JSON.stringify({ withoutProjectionDecodable: !nativeImage.createFromBuffer(bytes).isEmpty(), withProjectionDecodable: !nativeImage.createFromBuffer(buffer).isEmpty() })); // NEW
                } // NEW
            } // NEW
            if (format === 'pdf') { // NEW
                const doc = await PDFDocument.load(Buffer.from(data)); assert.equal(decodeURIComponent(doc.getSubject()), xml); // NEW
                const streams = doc.context.enumerateIndirectObjects().filter(([, obj]) => obj instanceof PDFRawStream).map(([, obj]) => { try { return Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1'); } catch { return ''; } }).join('\n'); // NEW
                assert.match(streams, /0 1 0 (?:RG|rg)/, 'PDF must render projected green strokes'); // NEW
            } // NEW
        } // NEW
        console.log('MAP_EXPORT_RESULT: SVG PNG PDF passed; canonical PNG/PDF XML retained'); clearInterval(stop); finish(0); // NEW
    } catch (error) { console.error(error.stack); clearInterval(stop); finish(1); } // NEW
}); // NEW
