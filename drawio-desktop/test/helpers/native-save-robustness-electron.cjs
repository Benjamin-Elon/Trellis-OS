/** Hidden native fixture: shipped LocalFile methods, real IPC and the production filesystem owner. */ // CHANGE
const { app, BrowserWindow, ipcMain, dialog } = require('electron'); // CHANGE
const fs = require('node:fs/promises'), syncFs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict'); // CHANGE
const { pathToFileURL } = require('node:url'), { parse } = require('@babel/parser'), traverse = require('@babel/traverse').default; // CHANGE
const { createFixtureQuit } = require('./electron-shutdown.cjs'), finish = createFixtureQuit(app, dialog); // CHANGE
const profile = process.env.TRELLIS_NATIVE_SAVE_PROFILE; // CHANGE
if (!profile || path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('trellis-native-save-')) throw Error('A disposable native-save profile is required.'); // CHANGE
for (const name of ['app-data', 'browser', 'session']) syncFs.mkdirSync(path.join(profile, name), { recursive: true }); // CHANGE
app.setPath('appData', path.join(profile, 'app-data')); app.setPath('userData', path.join(profile, 'browser')); app.setPath('sessionData', path.join(profile, 'session')); // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('no-sandbox'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const control = setInterval(() => { if (process.env.TRELLIS_FIXTURE_STOP_FILE && syncFs.existsSync(process.env.TRELLIS_FIXTURE_STOP_FILE)) finish(1); }, 100); // CHANGE
app.on('will-quit', () => clearInterval(control)); app.on('window-all-closed', () => {}); // CHANGE
app.whenReady().then(async () => { // CHANGE
    let window, rename = fs.rename; // CHANGE
    try { // CHANGE
        const { createNativeFileWriter } = await import(pathToFileURL(path.join(__dirname, '../../src/main/trellis-native-file-writer.js'))); // CHANGE
        const filename = path.join(profile, 'Garden.drawio'), backup = path.join(profile, '.$Garden.drawio.bkp'), original = '<mxGraphModel><root/></mxGraphModel>', next = '<mxGraphModel><root><mxCell id="new"/></root></mxGraphModel>'; // CHANGE
        await fs.writeFile(filename, original); await fs.writeFile(backup, 'previous backup'); const stat = await fs.stat(filename), writer = createNativeFileWriter(); let fail = true; // CHANGE
        fs.rename = async (source, destination) => { if (fail && destination === backup) { fail = false; throw Object.assign(new Error('Injected backup replacement failure'), { code: 'EIO' }); } return rename(source, destination); }; // CHANGE
        ipcMain.handle('native-save', async (_event, input) => { try { return { stat: await writer.save({ path: filename, encoding: 'utf8' }, input.data, input.stat, false) }; } catch (error) { return { error: error.message }; } }); // CHANGE
        ipcMain.handle('native-save-state', async () => ({ document: await fs.readFile(filename, 'utf8'), backup: await fs.readFile(backup, 'utf8') })); // CHANGE
        const source = await fs.readFile(path.join(__dirname, '../../drawio/src/main/webapp/js/diagramly/ElectronApp.js'), 'utf8'), methods = {}; // CHANGE
        traverse(parse(source, { sourceType: 'script' }), { AssignmentExpression(entry) { const left = source.slice(entry.node.left.start, entry.node.left.end); if (['LocalFile.prototype.save', 'LocalFile.prototype.saveFile'].includes(left)) methods[left] = source.slice(entry.node.start, entry.node.end); } }); // CHANGE
        assert.equal(Object.keys(methods).length, 2); // CHANGE
        window = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false } }); // CHANGE: test-only renderer; no production permission changes.
        await window.loadURL('about:blank'); // CHANGE
        const result = await window.webContents.executeJavaScript(`(async () => { // CHANGE
            const assert = require('node:assert/strict'), ipc = require('electron').ipcRenderer; // CHANGE
            function LocalFile() {} function DrawioFile() {} // CHANGE
            const mxUtils = { bind: (owner, callback) => callback.bind(owner) }, EditorUi = { enableDrafts: false }; let autoSaveEnabled = false; // CHANGE
            DrawioFile.prototype.save = function (_revision, success) { success(); }; // CHANGE
            const electron = { request: (input, success, error) => ipc.invoke('native-save', { data: input.data, stat: input.origStat }).then(result => result.error ? error(result.error, { message: result.error }) : success(result.stat)) }; // CHANGE
            ${Object.values(methods).join(';\n')} // CHANGE
            const file = new LocalFile(); Object.assign(file, { data: ${JSON.stringify(next)}, stat: ${JSON.stringify(stat)}, fileObject: { path: ${JSON.stringify(filename)}, name: 'Garden.drawio' }, modified: true, isEditable: () => true, getData() { return this.data; }, setShadowModified(value) { this.shadow = value; }, getShadowModified() { return this.shadow; }, setModified(value) { this.modified = value; }, fileSaved(_data, _stat, success) { success(); }, contentChanged() {} }); // CHANGE
            file.ui = { getCurrentFile: () => file, watchFile() {} }; // CHANGE
            const save = () => new Promise(resolve => file.save(false, () => resolve(true), () => resolve(false))); // CHANGE
            assert.equal(await save(), false); assert.equal(file.modified, true); assert.equal(file.savingFile, false); assert.equal(file.__trellisLocalSavePending, null); // CHANGE
            assert.deepEqual(await ipc.invoke('native-save-state'), { document: ${JSON.stringify(original)}, backup: 'previous backup' }); // CHANGE
            assert.equal(await save(), true); assert.equal(file.modified, false); assert.equal(file.savingFile, false); assert.equal(file.__trellisLocalSavePending, null); // CHANGE
            assert.deepEqual(await ipc.invoke('native-save-state'), { document: ${JSON.stringify(next)}, backup: ${JSON.stringify(original)} }); // CHANGE
            return { dirtyRetainedOnFailure: true, saveGateReleased: true, retrySaved: true }; // CHANGE
        })()`, true); // CHANGE
        console.log('NATIVE_SAVE_ROBUSTNESS:' + JSON.stringify(result)); finish(0); // CHANGE
    } catch (error) { console.error(error.stack); finish(1); } // CHANGE
    finally { fs.rename = rename; if (window && !window.isDestroyed()) window.destroy(); } // CHANGE
}); // CHANGE
