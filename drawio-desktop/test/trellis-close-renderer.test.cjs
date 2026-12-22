/** Execute the actual renderer close preparation rather than reproducing its decisions. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const vm = require('node:vm'); // NEW
const parser = require('@babel/parser'); // NEW
const traverse = require('@babel/traverse').default; // NEW
const root = path.resolve(__dirname, '..'); // NEW

function productionFunction(filename, name, context) { // NEW
    const source = fs.readFileSync(path.join(root, filename), 'utf8'); // NEW
    const ast = parser.parse(source, { sourceType: 'unambiguous' }); let selected; // NEW
    traverse(ast, { noScope: true, FunctionDeclaration(entry) { if (entry.node.id?.name === name) selected = entry.node; } }); // NEW
    assert.ok(selected, name); return vm.runInNewContext('(' + source.slice(selected.start, selected.end) + ')', context); // NEW
} // NEW
function fixture() { // NEW
    const listeners = new Map(), replies = [], deletes = [], inputs = new Map(); // NEW
    let xml = '<graph/>', current, failure = null, failureAction = null, fileExists = true, retainDraft = false; // CHANGE
    const checkFileExists = productionFunction('src/main/electron.js', 'checkFileExists', { path, fs: { existsSync: () => fileExists } }); // NEW: exercise the production IPC response contract.
    const win = { addEventListener: (type, callback) => inputs.set(type, callback), removeEventListener: type => inputs.delete(type) }; // NEW
    const file = { fileObject: { draftFileName: '/isolated/draft.drawio' }, modified: true, isModified() { return this.modified; }, saveDraft() {}, removeDraft: async () => {} }; current = file; // NEW
    const ui = { getCurrentFile: () => current, getXmlFileData: () => xml, editor: { graph: { isEditing: () => false } }, removeDatabaseItem: (_key, resolve, reject) => failure ? reject(failure) : resolve(), handleFileChange() {} }; // NEW
    const install = productionFunction('drawio/src/main/webapp/js/diagramly/ElectronApp.js', 'installTrellisClosePreparation', { // NEW
        window: win, document: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } }, // NEW
        electron: { registerMsgListener: (name, callback) => listeners.set(name, callback), sendMessage: (_name, reply) => replies.push(reply) }, // NEW
        mxUtils: { getXml: node => node }, EditorUi: { enableDrafts: true }, requestSync: async input => { if (failure && (!failureAction || failureAction === input.action)) throw failure; if (input.action === 'checkFileExists') return checkFileExists(input.pathParts); deletes.push(input.file); if (!retainDraft) fileExists = false; } // CHANGE
    }); install(ui); // NEW
    return { file, win, inputs, deletes, ui, replies, setXml: value => { xml = value; }, setFile: value => { current = value; }, fail: (value, action = null) => { failure = value; failureAction = action; }, retainDraft: () => { retainDraft = true; }, // CHANGE
        async request(phase, snapshotId) { await listeners.get('isModified')({ phase, snapshotId, uniqueId: String(replies.length) }); return replies.at(-1); } }; // NEW
} // NEW
test('garden close detects unapplied entries and only saves them on explicit approval', async () => { // CHANGE
    const f = fixture(); f.file.__trellisDisableDrafts = true; f.file.modified = false; // CHANGE
    let dirty = true, revision = 0, fail = true; // CHANGE
    f.win.Trellis = { sharing: { hasUncommittedEditors: () => dirty, editorRevision: () => revision, async commitOpenEditors() { if (fail) throw new Error('Invalid editor input'); dirty = false; f.file.modified = true; } } }; // CHANGE
    f.file.save = (_revision, done) => { f.file.modified = false; done(); }; // CHANGE
    const prepared = await f.request('prepare'); assert.equal(prepared.garden, true); assert.equal(prepared.isModified, true); // CHANGE
    assert.match((await f.request('save', prepared.snapshotId)).error, /Invalid editor input/); assert.equal(dirty, true); // CHANGE
    revision++; assert.match((await f.request('save', prepared.snapshotId)).error, /garden changed/); // CHANGE
    fail = false; const approved = await f.request('prepare'); const saved = await f.request('save', approved.snapshotId); // CHANGE
    assert.equal(saved.error, undefined); assert.equal(saved.isModified, false); assert.equal(dirty, false); assert.equal(f.deletes.length, 0); // CHANGE
}); // CHANGE
test('identity locking stops when a window cannot check unsaved changes', async () => { // NEW
    let locked = false; const lock = productionFunction('src/main/electron.js', 'lockIdentitySafely', { windowsRegistry: [{ isDestroyed: () => false }], closeRequestSequence: 0, ipcMain: {}, validateSender() {}, requestWindowReply: async () => ({ error: 'Editor check failed' }), getIdentityService: async () => ({ lock: async () => { locked = true; } }) }); // NEW
    await assert.rejects(lock(), /Cannot check unsaved changes.*Editor check failed/); assert.equal(locked, false); // NEW
}); // NEW
test('project logout waits for approved saves and rejects canceled saves or obsolete discard decisions', async () => { // CHANGE
    for (const mode of ['save', 'local-save', 'canceled-save', 'failed-save', 'changed']) { // CHANGE
        const events = [], win = { isDestroyed: () => false, webContents: { send: name => events.push(name) } }; // CHANGE
        const lock = productionFunction('src/main/electron.js', 'lockIdentitySafely', { // CHANGE
            windowsRegistry: [win], closeRequestSequence: 0, ipcMain: {}, validateSender() {}, canNotifyWindow: () => true, // CHANGE
            requestWindowReply: async () => ({ isModified: true, garden: mode !== 'local-save' && mode !== 'canceled-save', snapshotId: 'original' }), // CHANGE
            dialog: { showMessageBox: async (_win, { buttons }) => { assert.ok(buttons.includes('Save and Log Out')); return { response: mode === 'changed' ? 1 : 2 }; } }, // CHANGE
            closeReply: async (_win, phase, approval) => { assert.equal(phase, 'save'); assert.equal(approval.snapshotId, 'original'); events.push('save'); return mode === 'failed-save' ? { error: 'Disk unavailable' } : { garden: mode !== 'local-save', isModified: mode === 'canceled-save', snapshotId: 'saved' }; }, // CHANGE
            validateWindowClose: async (_win, approval) => { events.push('seal'); return approval.snapshotId === 'saved'; }, // CHANGE
            releaseWindowClose: () => events.push('release'), getIdentityService: async () => ({ lock: async () => events.push('lock') }) // CHANGE
        }); // CHANGE
        if (mode === 'save' || mode === 'local-save') { assert.equal((await lock()).ok, true); assert.deepEqual(events, ['save', 'seal', 'lock', 'trellisIdentityLocked', 'release']); } // CHANGE
        else if (mode === 'canceled-save') { assert.equal((await lock()).canceled, true); assert.deepEqual(events, ['save']); } // NEW
        else { await assert.rejects(lock(), mode === 'changed' ? /changed during logout/ : /Disk unavailable/); assert.equal(events.includes('lock'), false); } // CHANGE
    } // CHANGE
}); // CHANGE
test('canceling an untitled Save during logout returns without deleting the draft', async () => { // NEW
    const f = fixture(); f.file.save = (_revision, _done, _failed, _unloading, _overwrite, cancel) => cancel(); const prepared = await f.request('prepare'), saved = await f.request('save', prepared.snapshotId); // NEW
    assert.equal(saved.error, undefined); assert.equal(saved.isModified, true); assert.equal(saved.garden, false); assert.equal(f.deletes.length, 0); // NEW
}); // NEW
/** Run the desktop save methods themselves so native cancellation cannot leave navigation pending. */ // NEW
function desktopSaveFixture(editable = true) { // NEW
    const source = fs.readFileSync(path.join(root, 'drawio/src/main/webapp/js/diagramly/ElectronApp.js'), 'utf8'), methods = new Map(); // NEW
    traverse(parser.parse(source), { noScope: true, AssignmentExpression(entry) { if (/^LocalFile\.prototype\.(save|saveFile|saveAs)$/.test(source.slice(entry.node.left.start, entry.node.left.end))) methods.set(entry.node.left.property.name, source.slice(entry.node.right.start, entry.node.right.end)); } }); // NEW
    const events = [], writes = [], storage = new Map(), pendingWrites = []; let destination = null, failure = null, deferWrites = false; // CHANGE
    function LocalFile() {} // NEW
    const context = { window: {Trellis:{users:{getCurrentUser:() => ({portableIdentityId:'save-fixture'})}}}, LocalFile, LocalLibrary: function() {}, DrawioFile: { prototype: { save(_revision, success) { this.data = '<mxfile><diagram>one</diagram><diagram>two</diagram></mxfile>'; success(); } } }, autoSaveEnabled: false, EditorUi: { enableDrafts: true }, // CHANGE: standalone Save As still runs in a browser window.
        mxUtils: { bind: (scope, callback) => callback.bind(scope) }, localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }, // NEW
        requestSync: async input => input === 'getDocumentsFolder' ? '/documents' : input.action === 'showSaveDialog' ? destination : '/documents', // NEW
        electron: { request(input, success, error) { writes.push(input); const complete = () => failure ? error('permission', failure) : success({ mtimeMs: writes.length }); if (deferWrites) pendingWrites.push(complete); else complete(); } } }; // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(root,'drawio/src/main/webapp/js/trellis-personal-preferences.js'),'utf8'),context); // NEW
    for (const [name, method] of methods) LocalFile.prototype[name] = vm.runInNewContext('(' + method + ')', context); // NEW
    const file = new LocalFile(); Object.assign(file, { title: 'Untitled.drawio', modified: true, editable, draft: 'recovery', isEditable() { return this.editable; }, setEditable(value) { this.editable = value; }, getTitle() { return this.title; }, getData() { return this.data; }, // NEW
        setShadowModified() {}, getShadowModified: () => false, setModified(value) { this.modified = value; }, fileSaved(_data, _stat, success) { success(); }, contentChanged() {}, addToRecent() {}, removeDraft() { this.draft = null; }, // NEW
        ui: { normalizeFilename: value => value, createFileSystemFilters: () => [], spinner: { stop() { events.push('stop'); } }, editor: { graph: {}, setAutosave() {} }, watchFile() {} } }); // CHANGE: reproduce the native editor's format-detection surface.
    return { file, events, writes, deferWrites: () => { deferWrites = true; }, completeWrite: () => pendingWrites.shift()(), destination: value => { destination = value; }, fail: value => { failure = value; }, save: () => { file.save(false, () => events.push('saved'), error => events.push(error), null, null, () => events.push('canceled')); return new Promise(resolve => setImmediate(resolve)); } }; // CHANGE
} // NEW
test('native first-save and read-only Save As cancellation complete quietly and retain recovery', async () => { // NEW
    for (const editable of [true, false]) { // NEW
        const f = desktopSaveFixture(editable); await f.save(); // NEW
        assert.equal(f.events.includes('canceled'), true); assert.equal(f.events.includes('saved'), false); assert.equal(f.writes.length, 0); assert.equal(f.file.modified, true); assert.equal(f.file.draft, 'recovery'); // NEW
        f.destination('/documents/Garden.drawio'); await f.save(); // NEW
        assert.equal(f.events.filter(event => event === 'saved').length, 1); assert.equal(f.writes.length, 1); assert.match(f.writes[0].data, /<diagram>one<\/diagram><diagram>two<\/diagram>/); assert.equal(f.file.modified, false); // NEW
    } // NEW
}); // NEW

test('native autosave without an optional success callback completes without throwing', async () => { // CHANGE
    const f = desktopSaveFixture(); f.file.fileObject = { path: '/documents/Autosave.drawio', name: 'Autosave.drawio' }; // CHANGE
    f.file.save(false, null, error => assert.fail(error.stack)); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(f.writes.length, 1); assert.equal(f.file.modified, false); // CHANGE
}); // CHANGE

test('overlapping local saves both complete in order instead of dropping the second callback', async () => { // CHANGE
    const f = desktopSaveFixture(), completed = []; f.file.fileObject = { path: '/documents/Autosave.drawio', name: 'Autosave.drawio' }; f.deferWrites(); // CHANGE
    f.file.save(false, () => completed.push('autosave'), error => assert.fail(error.stack)); // CHANGE
    f.file.save(false, () => completed.push('explicit'), error => assert.fail(error.stack)); assert.equal(f.writes.length, 1); // CHANGE
    f.completeWrite(); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(completed, ['autosave']); assert.equal(f.writes.length, 2); // CHANGE
    f.completeWrite(); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(completed, ['autosave', 'explicit']); assert.equal(f.file.__trellisLocalSavePending, null); // CHANGE
}); // CHANGE

test('a queued local save cannot capture a replacement diagram into the previous file', async () => { // CHANGE
    const f = desktopSaveFixture(); f.file.fileObject = { path: '/documents/Autosave.drawio', name: 'Autosave.drawio' }; f.deferWrites(); let rejected; // CHANGE
    f.file.save(false, () => {}, error => assert.fail(error.stack)); f.file.save(false, () => assert.fail('Replaced diagram was saved'), error => { rejected = error; }); // CHANGE
    f.file.ui.getCurrentFile = () => ({}); f.completeWrite(); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.match(rejected.message, /diagram changed/); assert.equal(f.writes.length, 1); // CHANGE
}); // CHANGE
test('desktop save failure retains the draft and existing callers need no cancellation callback', async () => { // NEW
    const f = desktopSaveFixture(), denied = new Error('Permission denied'); f.destination('/documents/Garden.drawio'); f.fail(denied); await f.save(); // NEW
    assert.equal(f.events.includes(denied), true); assert.equal(f.events.includes('saved'), false); assert.equal(f.file.draft, 'recovery'); assert.equal(f.file.modified, true); // NEW
    const legacy = desktopSaveFixture(); legacy.file.save(false, () => assert.fail('Canceled save succeeded'), () => assert.fail('Canceled save failed')); // NEW
    await new Promise(resolve => setImmediate(resolve)); assert.equal(legacy.writes.length, 0); // NEW
}); // NEW
test('source and packaged file closure release every page, tab, graph, and undo reference', () => { // NEW
    for (const filename of ['diagramly/EditorUi.js', 'app.min.js', 'integrate.min.js']) { // NEW
        const source = fs.readFileSync(path.join(root, 'drawio/src/main/webapp/js', filename), 'utf8'), bundled = filename.endsWith('.min.js'); // NEW
        const start = source.indexOf(bundled ? 'EditorUi.prototype.fileLoaded=function(' : 'EditorUi.prototype.fileLoaded = function('), end = source.indexOf('EditorUi.prototype.getHashValueForPages', start); // NEW
        assert.ok(start >= 0 && end > start); const events = []; let current = { removeListener() {}, close() { events.push('close'); } }; // NEW
        function EditorUi() {} EditorUi.debug = () => {}; // NEW
        vm.runInNewContext(source.slice(start, end), { EditorUi, mxUtils: { bind: (scope, callback) => callback.bind(scope) } }); // NEW
        const ui = new EditorUi(); Object.assign(ui, { currentPage: {}, pages: [{}, {}], fileNode: {}, tabContainer: { textContent: 'Old page tabs' }, // NEW
            getCurrentFile: () => current, setCurrentFile: value => { current = value; }, hideDialog() {}, logIfModified() {}, setGraphEnabled() {}, updateDocumentTitle() {}, setBackgroundImage() {}, clearStatus() {}, updateUi() {}, // NEW
            editor: { graph: { model: { clear() { assert.equal(ui.__trellisDocumentResetDepth, 1, filename); events.push('graph'); } } }, undoManager: { clear() { assert.equal(ui.__trellisDocumentResetDepth, undefined, filename); events.push('undo'); } } } }); // CHANGE: both source and shipped bundles scope the guard to each native clear.
        ui.fileLoaded(null, true); assert.equal(current, null); assert.equal(ui.currentPage, null); assert.equal(ui.pages, null); assert.equal(ui.fileNode, null); assert.equal(ui.tabContainer.textContent, ''); assert.equal(events[0], 'close'); assert.equal(events.filter(event => event === 'graph').length, 2); assert.equal(events.filter(event => event === 'undo').length, 2); assert.equal(ui.__trellisDocumentResetDepth, undefined); // CHANGE
    } // NEW
}); // NEW
test('approved snapshot stays local, seals input, and defers draft removal until discard', async () => { // NEW
    const f = fixture(), originalWriter = f.file.saveDraft; // NEW
    const approval = await f.request('prepare'); assert.equal(approval.isModified, true); assert.ok(approval.snapshotId); // NEW
    assert.equal(Object.hasOwn(approval, 'xml'), false); assert.equal(f.deletes.length, 0); // NEW
    assert.equal((await f.request('seal', approval.snapshotId)).snapshotValid, true); // NEW
    assert.equal(f.win.__trellisClosing, true); assert.equal(f.inputs.size, 5); assert.notEqual(f.file.saveDraft, originalWriter); // NEW
    const reply = await f.request('discard', approval.snapshotId); assert.deepEqual(f.deletes, ['/isolated/draft.drawio']); // CHANGE
    assert.equal(reply.snapshotValid, true); assert.equal(reply.error, undefined); assert.equal(reply.draftCleanupWarning, undefined); // NEW
}); // NEW
test('Cancel restores input and the draft writer without deleting a draft', async () => { // NEW
    const f = fixture(), writer = f.file.saveDraft, approval = await f.request('prepare'); // NEW
    await f.request('seal', approval.snapshotId); await f.request('cancel'); // NEW
    assert.equal(f.win.__trellisClosing, false); assert.equal(f.inputs.size, 0); assert.equal(f.file.saveDraft, writer); assert.equal(f.deletes.length, 0); // NEW
}); // NEW
test('edits, replacement documents, and saves invalidate an approved snapshot', async () => { // NEW
    for (const mutation of [f => f.setXml('<changed/>'), f => f.setFile({ ...f.file }), f => { f.file.savingFile = true; }, f => { f.file.modified = false; }]) { // NEW
        const f = fixture(), approval = await f.request('prepare'); mutation(f); // NEW
        assert.equal((await f.request('seal', approval.snapshotId)).snapshotValid, false); // NEW
        await f.request('discard', approval.snapshotId); assert.equal(f.deletes.length, 0); // NEW
    } // NEW
}); // NEW
test('deletion and existence-check failures return correlated cleanup warnings', async () => { // CHANGE
    for (const action of ['deleteFile', 'checkFileExists']) { // NEW
        const f = fixture(), approval = await f.request('prepare'); f.fail(new Error('Disk unavailable'), action); // CHANGE
        const reply = await f.request('discard', approval.snapshotId); // CHANGE
        assert.equal(reply.error, undefined); assert.equal(reply.draftCleanupWarning, 'Disk unavailable'); assert.equal(reply.snapshotValid, true); assert.ok(reply.uniqueId); // NEW
    } // NEW
}); // CHANGE
test('a deletion safety guard that retains the draft returns a cleanup warning', async () => { // CHANGE
    const f = fixture(), approval = await f.request('prepare'); f.retainDraft(); // NEW
    const reply = await f.request('discard', approval.snapshotId); // NEW
    assert.equal(reply.error, undefined); assert.match(reply.draftCleanupWarning, /filesystem safety check/); assert.equal(f.file.modified, true); // CHANGE
}); // NEW
test('IndexedDB draft removal waits for transaction completion and preserves IDs on failure', async () => { // NEW
    const f = fixture(); f.file.fileObject = null; f.file.draftId = 'sample'; // NEW
    const approval = await f.request('prepare'); f.fail(new Error('Transaction aborted')); // NEW
    const reply = await f.request('discard', approval.snapshotId); // NEW
    assert.equal(reply.error, undefined); assert.match(reply.draftCleanupWarning, /aborted/); assert.equal(f.file.draftId, 'sample'); assert.equal(f.file.usedDraftId, undefined); // CHANGE
    f.fail(null); let completeTransaction, completed = false; // CHANGE
    f.ui.removeDatabaseItem = (_key, resolve) => { completeTransaction = resolve; }; // NEW
    const pending = f.request('discard', approval.snapshotId).then(result => { completed = true; return result; }); // NEW
    await new Promise(resolve => setImmediate(resolve)); assert.equal(completed, false); assert.equal(f.file.draftId, 'sample'); // NEW
    completeTransaction(); const success = await pending; // NEW
    assert.equal(success.error, undefined); assert.equal(success.draftCleanupWarning, undefined); assert.equal(f.file.draftId, null); assert.equal(f.file.usedDraftId, 'sample'); // CHANGE
}); // NEW
test('reference draft flush failures stay blocking during seal and discard', async () => { // NEW
    for (const phase of ['seal', 'discard']) { // NEW
        const f = fixture(), approval = await f.request('prepare'); // NEW
        f.ui.editor.graph.__trellisReferences = { flushDrafts: async () => { throw new Error('Reference drafts unavailable'); } }; // NEW
        const reply = await f.request(phase, approval.snapshotId); // NEW
        assert.equal(reply.error, 'Reference drafts unavailable'); assert.equal(reply.draftCleanupWarning, undefined); assert.equal(f.deletes.length, 0); // NEW
    } // NEW
}); // NEW
test('garden discard leaves obsolete native and private drafts untouched', async () => { // CHANGE
    const f = fixture(); f.file.__trellisDisableDrafts = true; f.file.__trellisDiscardCheckpoint = () => assert.fail('No checkpoint deletion'); // CHANGE
    const prepared = await f.request('prepare'); const discarded = await f.request('discard', prepared.snapshotId); // CHANGE
    assert.equal(discarded.draftCleanupWarning, undefined); assert.equal(f.deletes.length, 0); // CHANGE
}); // CHANGE
test('production close adapter logs cleanup warnings and completes window close and Quit', async () => { // NEW
    const { createLifecycleCoordinator } = await import('../src/main/trellis-lifecycle.js'); // NEW
    for (const action of ['close', 'quit']) { // NEW
        const f = fixture(), events = []; let destroyed = false; f.retainDraft(); // NEW
        const win = { isDestroyed: () => destroyed }, destroy = async () => { destroyed = true; events.push('destroy'); }; // NEW
        const context = { closeReply: async (_win, phase, approval) => f.request(phase, approval?.snapshotId), dialog: { showMessageBoxSync: () => 1 }, log: { warn: (...args) => events.push(args.join(' ')) } }; // NEW
        const discard = productionFunction('src/main/electron.js', 'discardWindowDraft', context); // NEW
        const coordinator = createLifecycleCoordinator({ getWindows: () => [win], // NEW
            prepare: productionFunction('src/main/electron.js', 'prepareWindowClose', context), validate: productionFunction('src/main/electron.js', 'validateWindowClose', context), // NEW
            release: () => f.request('cancel'), discard, commit: async (_win, approval) => { await discard(win, approval); await destroy(); }, // NEW
            destroy, stop: async () => { events.push('stop'); }, exit: async () => { events.push('exit'); }, onError: error => assert.fail(error.stack) }); // NEW
        assert.equal(await (action === 'close' ? coordinator.requestClose(win) : coordinator.requestQuit()), true); // NEW
        assert.equal(destroyed, true); assert.match(events[0], /draft may remain.*filesystem safety check/i); // NEW
        assert.deepEqual(events.slice(1), action === 'close' ? ['destroy'] : ['stop', 'destroy', 'exit']); // NEW
    } // NEW
}); // NEW
test('production close adapter still rejects blocking errors, invalid snapshots and unanswered requests', async () => { // NEW
    for (const response of [{ error: 'Reference drafts unavailable', snapshotValid: true, draftCleanupWarning: 'Cleanup unavailable' }, { snapshotValid: false, draftCleanupWarning: 'Cleanup unavailable' }, new Error('Renderer unavailable')]) { // NEW
        const warnings = [], discard = productionFunction('src/main/electron.js', 'discardWindowDraft', { // NEW
            closeReply: async () => { if (response instanceof Error) throw response; return response; }, log: { warn: (...args) => warnings.push(args) } }); // NEW
        await assert.rejects(discard({ isDestroyed: () => false }, {}), /Reference drafts unavailable|document changed|Renderer unavailable/); assert.equal(warnings.length, 0); // NEW
    } // NEW
}); // NEW
test('clean and empty startup documents complete without draft deletion', async () => { // NEW
    for (const empty of [false, true]) { // NEW
        const f = fixture(); f.file.modified = false; if (empty) f.setFile(null); // NEW
        const approval = await f.request('prepare'); assert.equal(approval.isModified, false); // NEW
        assert.equal((await f.request('seal', approval.snapshotId)).snapshotValid, true); // NEW
        await f.request('discard', approval.snapshotId); assert.equal(f.deletes.length, 0); // NEW
    } // NEW
}); // NEW
test('preload fallback correlates startup preparation and stops matching once editor listeners exist', () => { // NEW
    const callbacks = new Map(), replies = [], msgListeners = {}; // NEW
    const ensure = productionFunction('src/main/electron-preload.js', 'ensureMsgListener', { msgListeners, ipcRenderer: { on: (name, callback) => callbacks.set(name, callback), send: (_name, value) => replies.push(value) } }); // NEW
    ensure('isModified'); const receive = callbacks.get('isModified'); // NEW
    receive({}, { phase: 'prepare', uniqueId: 'p' }); assert.equal(replies[0].uniqueId, 'p'); // NEW
    receive({}, { phase: 'seal', uniqueId: 's', snapshotId: replies[0].snapshotId }); assert.equal(replies[1].snapshotValid, true); // NEW
    receive({}, { phase: 'cancel' }); assert.equal(replies.length, 2); // NEW
    let delivered; msgListeners.isModified.push(payload => { delivered = payload; }); // NEW
    receive({}, { phase: 'seal', uniqueId: 'next' }); assert.equal(delivered.uniqueId, 'next'); assert.equal(replies.length, 2); // NEW
}); // NEW

function trayFixture(createSharingTray) { // NEW
    const context = { process: { pid: 1 }, lifecycle: { acceptsWork: true }, sharingTray: null, sharingTrayCreation: null, backgroundFailureShown: false, // CHANGE
        hasConfiguredSync: () => true, createSharingTray, sharingGroup: {}, app: {}, Tray: {}, menu: {}, nativeImage: {}, store: {}, path, codeDir: root, // NEW
        createWindow: () => null, bindWindowLoad() {}, disposeSharingTray() { context.sharingTray.dispose(); context.sharingTray = null; }, log: { error() {}, info() {} }, quitWithoutTray: async () => { context.quits++; }, quits: 0 }; // NEW
    return { context, ensure: productionFunction('src/main/electron.js', 'ensureSharingTray', context) }; // NEW
} // NEW
test('failed native tray creation requests the agreed explanatory quit once per attempt', async () => { // NEW
    let attempts = 0; const f = trayFixture(async () => { attempts++; throw new Error('No tray'); }); // NEW
    await Promise.all([f.ensure(), f.ensure()]); assert.equal(attempts, 1); assert.equal(f.context.quits, 1); assert.equal(f.context.sharingTray, null); // NEW
}); // NEW
test('delayed tray creation is disposed when committed shutdown overtakes it', async () => { // NEW
    let ready, disposed = false; const f = trayFixture(() => new Promise(resolve => { ready = resolve; })); // NEW
    const pending = f.ensure(); f.context.lifecycle.acceptsWork = false; ready({ dispose() { disposed = true; } }); await pending; // NEW
    assert.equal(disposed, true); assert.equal(f.context.sharingTray, null); // NEW
}); // NEW

/** Execute the actual resource-stop adapter with independent failure points and a real disposal controller. */ // NEW
function shutdownFixture(overrides = {}) { // NEW
    const events = [], native = { destroyed: false, isDestroyed() { return this.destroyed; } }; // NEW
    const context = { libraryMaps: { reset() {} }, regionalMaps:{cancelExpired(){}}, mapAuthorization:require('../src/main/trellis-service-work.js').createServiceWork('Map authorization'), waitUntil: require('../src/main/trellis-service-work.js').waitUntil, process: { pid: 1 }, sharingTray: { tray: native, dispose() { events.push('tray'); native.destroyed = true; } }, // NEW
        log: { info() {}, error() {}, warn() {} }, inviteMailService: { clear() { events.push('mail'); } }, clearInterval() {}, identityRefreshTimer: null, mobileGatewayService: null, deviceConnectionsService: null, invitationExchangesService: null, fieldWorker: null, memberHubService: null, journalService: null, eventsService: null, gardenCommunityService: null, // CHANGE: explicitly represent every optional owner used by the production stop adapter.
        syncNotice: { dispose() { events.push('notice'); } },
        sharingService: { stop: async () => { events.push('transport'); } }, identityTransports: new Map(), windowsRegistry: [], fileWatchRegistry: { unwatchWindow() {} }, historyService: { close() {} }, dbRegistry: new Map(), dbRegistryPaths: new Map(), ...overrides }; // NEW
    context.mapCostChecks = require('../src/main/trellis-service-work.js').createServiceWork('Map network checks');
    context.disposeSharingTray = productionFunction('src/main/electron.js', 'disposeSharingTray', context); // NEW
    return { context, events, stop: productionFunction('src/main/electron.js', 'stopTrellisResources', context) }; // NEW
} // NEW

test('Quit waits for a running network cost helper alongside transport shutdown', async () => {
    const f = shutdownFixture();
    const probe = Promise.withResolvers();
    const check = f.context.mapCostChecks.track(() => probe.promise);
    const closing = f.stop({ deadline: Date.now() + 2500 }).then(() => f.events.push('closed'));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(f.events.includes('transport'));
    assert.ok(f.events.includes('notice'));
    assert.ok(!f.events.includes('closed'));
    assert.equal(f.context.mapCostChecks.stopped, true);
    probe.resolve('unknown');
    await Promise.all([check, closing]);
    assert.ok(f.events.includes('closed'));
});

test('Quit drains an in-flight map authorization before stopping project verification', async () => {
    let resets = 0;
    const f=shutdownFixture({ libraryMaps: { reset() { resets++; } } });
    let finish;
    const check=f.context.mapAuthorization.track(async()=>{
        await new Promise(resolve=>{finish=resolve;});
        f.events.push('verified');
        f.context.mapAuthorization.assertActive();
    });
    const closing=f.stop({deadline:Date.now()+2500});
    await assert.rejects(f.context.mapAuthorization.track(()=>assert.fail('late storage read')),{code:'ABORT_ERR'});
    assert.ok(!f.events.includes('transport'));
    finish();
    await assert.rejects(check,{code:'ABORT_ERR'});
    await closing;
    assert.equal(resets, 1);
    assert.ok(f.events.indexOf('transport')>f.events.indexOf('verified'));
});

test('stalled journal and messaging drains cannot suppress transport Stop or remaining cleanup', async () => { // CHANGE
    const starts = [], cleaned = []; // CHANGE
    const f = shutdownFixture({ memberHubService: { stop: () => { starts.push('messages'); return new Promise(() => {}); } }, journalService: { stop: () => { starts.push('journals'); return new Promise(() => {}); } }, sharingService: { stop: async () => { starts.push('transport'); } }, identityTransports: new Map([['identity', { stop: async () => { starts.push('identity'); } }]]), windowsRegistry: [{}], fileWatchRegistry: { unwatchWindow: () => cleaned.push('watch') }, historyService: { close: () => cleaned.push('history') }, dbRegistry: new Map([['db', { close: () => cleaned.push('database') }]]) }); // CHANGE
    const stopping = f.stop({ deadline: Date.now() + 40 }); // CHANGE
    await assert.rejects(stopping, error => error.name === 'AggregateError' && error.errors.length === 2 && error.errors.every(failure => failure.code === 'SERVICE_STOP_TIMEOUT')); // CHANGE
    assert.deepEqual(starts.sort(), ['identity', 'journals', 'messages', 'transport']); assert.deepEqual(cleaned.sort(), ['database', 'history', 'watch']); // CHANGE
}); // CHANGE

test('a rejected local drain still stops every transport and closes the remaining resources', async () => { // CHANGE
    let stopped = 0, closed = 0; // CHANGE
    const f = shutdownFixture({ journalService: { stop: async () => { throw Error('Journal drain failure'); } }, sharingService: { stop: async () => { stopped++; } }, historyService: { close: () => { closed++; } } }); // CHANGE
    await assert.rejects(f.stop({ deadline: Date.now() + 1000 }), /cleanup failure/); assert.equal(stopped, 1); assert.equal(closed, 1); // CHANGE
}); // CHANGE

test('shutdown diagnostics cannot prevent remaining cleanup when a logger also fails', async () => { // CHANGE
    let closed = 0; // CHANGE
    const f = shutdownFixture({ journalService: { stop: async () => { throw Error('Journal failure'); } }, log: { info() {}, warn() {}, error() { throw Error('Logger failure'); } }, historyService: { close: () => { closed++; } } }); // CHANGE
    await assert.rejects(f.stop({ deadline: Date.now() + 1000 }), /cleanup failure/); assert.equal(closed, 1); assert.ok(f.events.includes('transport')); // CHANGE
}); // CHANGE

test('committed shutdown removes the tray before any failing local or asynchronous cleanup', async () => { // NEW
    for (const overrides of [{ inviteMailService: { clear() { throw Error('Mail failure'); } } }, { memberHubService: { stop: async () => { throw Error('Hub failure'); } } }, { windowsRegistry: [{}], fileWatchRegistry: { unwatchWindow() { throw Error('Watch failure'); } } }, { historyService: { close() { throw Error('History failure'); } } }]) { // NEW
        const f = shutdownFixture(overrides); await assert.rejects(f.stop({ deadline: Date.now() + 10000 }), /failure/); // NEW
        assert.equal(f.events[0], 'tray'); assert.equal(f.context.sharingTray, null); // NEW
    } // NEW
}); // NEW

test('tray cleanup failure neither masks a transport error nor prevents final-exit retry', async () => { // NEW
    let attempts = 0; const native = { isDestroyed: () => attempts >= 2 }; // NEW
    const f = shutdownFixture({ sharingTray: { tray: native, dispose() { if (++attempts === 1) throw Error('Native failure'); } }, sharingService: { stop: async () => { throw Error('Transport failure'); } } }); // NEW
    await assert.rejects(f.stop({ deadline: Date.now() + 10000 }), /owned transport/i); assert.ok(f.context.sharingTray); // NEW
    const app = new (require('node:events').EventEmitter)(), source = fs.readFileSync(path.join(root, 'src/main/electron.js'), 'utf8'); // NEW
    let loadingDisposed = 0; const loadingWindows = new Map([['loading', { dispose() { loadingDisposed++; } }]]); // NEW: final-exit hooks also retire native loading surfaces.
    const ast = parser.parse(source, { sourceType: 'module' }); // NEW
    for (const entry of ast.program.body) { // NEW
        const call = entry.expression; if (call?.callee?.object?.name === 'app' && call.callee.property?.name === 'on' && ['will-quit', 'quit'].includes(call.arguments[0]?.value)) vm.runInNewContext(source.slice(entry.start, entry.end), { app, loadingWindows, disposeSharingTray: f.context.disposeSharingTray }); // CHANGE
    } // NEW
    app.emit('will-quit'); app.emit('quit'); assert.equal(attempts, 2); assert.equal(f.context.sharingTray, null); // NEW
    assert.equal(loadingDisposed, 1); assert.equal(loadingWindows.size, 0); // NEW
}); // NEW

test('a stalled service cannot retain an icon after Quit commits', async () => { // NEW
    let finish; const f = shutdownFixture({ sharingService: { stop: () => new Promise(resolve => { finish = resolve; }) } }); // NEW
    const pending = f.stop({ deadline: Date.now() + 10000 }); assert.equal(f.context.sharingTray, null); await new Promise(resolve => setImmediate(resolve)); assert.equal(typeof finish, 'function'); // CHANGE: optional asynchronous resource owners may precede the transport; tray disposal must still be immediate.
    finish(); await pending; // NEW
}); // NEW

for (const owner of ['mobileGatewayService','deviceConnectionsService', 'invitationExchangesService', 'fieldWorker']) { // NEW
    for (const outcome of ['completed', 'rejected', 'timed out']) test(owner + ' shutdown ' + outcome + ' preserves independent transport and resource cleanup', async () => { // NEW
        const starts = [], cleaned = [], failure = new Error(owner + ' rejected'); // NEW
        const f = shutdownFixture({ // NEW
            [owner]: { stop() { starts.push(owner); if (outcome === 'rejected') return Promise.reject(failure); if (outcome === 'timed out') return new Promise(() => {}); } }, // NEW
            sharingService: { stop: async () => { starts.push('transport'); } }, historyService: { close: () => cleaned.push('history') } // NEW
        }); // NEW
        const stopping = f.stop({ deadline: Date.now() + (outcome === 'timed out' ? 40 : 1000) }); // NEW
        if (outcome === 'completed') await stopping; // NEW
        else await assert.rejects(stopping, error => error.name === 'AggregateError' && error.errors.length === 1 && (outcome === 'rejected' ? error.errors[0] === failure : error.errors[0].code === 'SERVICE_STOP_TIMEOUT')); // NEW
        assert.deepEqual(starts.sort(), [owner, 'transport'].sort()); assert.deepEqual(cleaned, ['history']); // NEW
        assert.equal(f.events[0], 'tray'); assert.equal(f.context.sharingTray, null); // NEW
    }); // NEW
} // NEW

test('sender validation rejects absent and destroyed frames without reading invalid URLs', () => { // NEW
    const validate = productionFunction('src/main/electron.js', 'validateSender', { codeUrl: 'file:///C:/application' }); // NEW
    assert.equal(validate(null), false); assert.equal(validate({ isDestroyed: () => true, get url() { throw new Error('disposed'); } }), false); // NEW
    assert.equal(validate({ get url() { throw new Error('disposed'); } }), false); // NEW
    assert.equal(validate({ url: 'file:///C:/application/index.html' }), true); assert.equal(validate({ url: 'https://untrusted.test' }), false); // NEW
}); // NEW
test('late IPC results never reply to destroyed or replaced renderer frames', () => { // NEW
    const sent = [], warnings = []; // NEW
    const reply = productionFunction('src/main/electron.js', 'replyToLiveFrame', { validateSender: frame => frame?.trusted === true, log: { warn: (_message, reason) => warnings.push(reason) } }); // NEW
    const event = { sender: { isDestroyed: () => false }, senderFrame: { trusted: true }, reply: (...value) => sent.push(value) }; // NEW
    reply(event, 'mainResp', { ok: true }); assert.equal(sent.length, 1); // NEW
    event.senderFrame = null; reply(event, 'mainResp', {}); assert.equal(sent.length, 1); // NEW
    event.senderFrame = { trusted: true }; event.sender.isDestroyed = () => true; reply(event, 'mainResp', {}); assert.equal(sent.length, 1); // NEW
    event.sender.isDestroyed = () => false; event.reply = () => { throw new Error('Disposed while replying'); }; reply(event, 'mainResp', {}); assert.equal(warnings.length, 1); // NEW
    assert.throws(() => reply({ reply() { throw new Error('CLI export failure'); } }, 'export-error', {}), /CLI export failure/); // NEW: custom main-owned export events preserve their existing failure handling.
}); // NEW

test('Resume All skips retired shares while resuming active shares and the identity catalog', async () => { // NEW
    const configured = [], registry = [{ shareId: 'live', paused: true }, { shareId: 'retired', revoked: true, paused: true }, { shareId: 'removed', localRemoved: true, paused: true }]; // NEW
    const identitySync = { paused: true }; // NEW
    const pause = productionFunction('src/main/trellis-syncthing-service.js', 'setPaused', { // NEW
        registry, identitySync, initialize: async () => {}, start: async () => {}, configureCanvas: async canvas => configured.push(canvas.shareId), // CHANGE: production pause now initializes its registry before validating a target.
        persist: async () => {}, emit() {}, writeAtomic: async () => {}, configureMetadataFolder: async () => configured.push('metadata'), // NEW
        metadataChannels: { pause: async paused => { assert.equal(paused, false); configured.push('community metadata'); } }, // NEW
        canvasById: id => registry.find(canvas => canvas.shareId === id), path, profile: '/isolated' // NEW
    }); // NEW
    await pause({ paused: false }); assert.deepEqual(configured, ['live', 'metadata', 'community metadata']); assert.equal(identitySync.paused, false); // CHANGE
    await assert.rejects(pause({ shareId: 'retired', paused: false }), /removed/); // NEW
}); // NEW

test('window actions use their live sender even when no native window has focus', () => { // NEW
    const calls = []; const action = productionFunction('src/main/electron.js', 'windowAction', { BrowserWindow: { getFocusedWindow: () => null } }); // NEW
    const sender = { isDestroyed: () => false, minimize: () => calls.push('sender'), isMaximized: () => true }; // NEW
    action('minimize', sender); assert.deepEqual(calls, ['sender']); assert.equal(action('isMaximized', sender), true); // NEW
    sender.isDestroyed = () => true; action('minimize', sender); action('minimize'); assert.equal(calls.length, 1); // NEW
}); // NEW
