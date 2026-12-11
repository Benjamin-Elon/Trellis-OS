/** Exercise the actual isolated preload bridge and main-frame-only IPC route. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), { EventEmitter } = require('node:events'); // NEW
const parser = require('@babel/parser'), traverse = require('@babel/traverse').default; // NEW
const preload = fs.readFileSync(path.join(__dirname, '../src/main/electron-preload.js'), 'utf8'); // NEW
const source = preload.slice(preload.indexOf('const loadingConnection'), preload.indexOf('let reqInfo')); // NEW
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }; // NEW
test('preload pins commands to its document capability and hides it from page callbacks', async () => { // NEW
    const ipcRenderer = new EventEmitter(), calls = [], states = []; let api; // NEW
    ipcRenderer.invoke = async (_channel, input) => { calls.push(input); return input.method === 'connect' ? { session: 'native-secret', visible: true, minimized: false, running: 1 } : { id: 'operation' }; }; // NEW
    vm.runInNewContext(source, { documentRequestPrefix: 'trellis:test:', ipcRenderer, contextBridge: { exposeInMainWorld(_name, value) { api = value; } }, console }); // NEW
    const detach = api.onState(value => states.push(value)); await api.request('begin', { method: 'connect', session: 'forged', kind: 'garden-open' }); await flush(); // NEW
    assert.equal(calls[0].documentId, 'trellis:test:'); assert.equal(calls[1].method, 'begin'); assert.equal(calls[1].session, 'native-secret'); assert.equal(states[0].session, undefined); // NEW
    ipcRenderer.emit('trellisLoadingState', {}, { session: 'retired', visible: false, minimized: true }); await flush(); assert.equal(states.length, 1); // NEW
    ipcRenderer.emit('trellisLoadingState', {}, { session: 'native-secret', visible: false, minimized: true, running: 0 }); await flush(); assert.equal(states.length, 2); assert.equal(states[1].minimized, true); // NEW
    detach(); assert.equal(ipcRenderer.listenerCount('trellisLoadingState'), 0); await assert.rejects(api.request('connect', { documentId: 'replacement' }), /Unsupported/); // NEW
}); // NEW
test('rejected native activation remains observable to the loading owner', async () => { // NEW
    const ipcRenderer = new EventEmitter(); let api; ipcRenderer.invoke = async () => { throw Error('Invalid loading sender.'); }; // NEW
    vm.runInNewContext(source, { documentRequestPrefix: 'test:', ipcRenderer, contextBridge: { exposeInMainWorld(_name, value) { api = value; } }, console: { warn() {} } }); // NEW
    await assert.rejects(api.request('begin', { kind: 'startup' }), /Invalid loading sender/); // NEW
}); // NEW
test('an older running main process cannot turn optional loading scheduling into a startup failure', async () => { // NEW
    const ipcRenderer = new EventEmitter(), warnings = [], states = []; let api, invocations = 0; // NEW
    ipcRenderer.invoke = async () => { invocations++; throw Error("Error invoking remote method 'trellisLoading': Error: No handler registered for 'trellisLoading'"); }; // NEW
    vm.runInNewContext(source, { documentRequestPrefix: 'reloaded:', ipcRenderer, contextBridge: { exposeInMainWorld(_name, value) { api = value; } }, console: { warn: value => warnings.push(value) } }); // NEW
    const detach = api.onState(value => states.push(value)), result = await api.request('begin', { kind: 'startup' }); // NEW
    assert.equal(result.supported, false); assert.equal(result.id, null); await api.request('finish', { id: null }); await flush(); // NEW
    assert.equal(invocations, 1); assert.equal(warnings.length, 1); assert.equal(states.length, 0); detach(); // NEW
}); // NEW
test('native loading IPC only reaches the controller of the validated current main frame', () => { // NEW
    const main = fs.readFileSync(path.join(__dirname, '../src/main/electron.js'), 'utf8'); let handler; // NEW
    traverse(parser.parse(main, { sourceType: 'module' }), { CallExpression(p) { const n = p.node; if (n.callee.object?.name === 'ipcMain' && n.callee.property?.name === 'handle' && n.arguments[0]?.value === 'trellisLoading') handler = main.slice(n.arguments[1].start, n.arguments[1].end); } }); // NEW
    assert.ok(handler); const frame = { valid: true }, sender = { id: 7, mainFrame: frame }, calls = [], loadingWindows = new Map([[7, { request(input) { calls.push(input); return 'ok'; } }]]); // NEW
    const receive = vm.runInNewContext('(' + handler + ')', { loadingWindows, validateSender: value => value?.valid }); // NEW
    assert.equal(receive({ sender, senderFrame: frame }, { method: 'state' }), 'ok'); // NEW
    assert.throws(() => receive({ sender, senderFrame: { valid: true } }, {}), /Invalid loading sender/); assert.throws(() => receive({ sender, senderFrame: null }, {}), /Invalid loading sender/); // NEW
    assert.throws(() => receive({ sender: { id: 9, mainFrame: frame }, senderFrame: frame }, {}), /unavailable/); assert.equal(calls.length, 1); // NEW
}); // NEW
