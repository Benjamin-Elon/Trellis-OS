/** Run the production preload request/response functions across two simulated document lifetimes. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // NEW
const { parse } = require('@babel/parser'), traverse = require('@babel/traverse').default; // NEW
const source = fs.readFileSync(path.join(__dirname, '../src/main/electron-preload.js'), 'utf8'); // NEW
let request, response; // NEW
traverse(parse(source), { noScope: true, FunctionDeclaration(p) { if (p.node.id.name === 'requestViaIPC') request = source.slice(p.node.start, p.node.end); }, CallExpression(p) { const n = p.node; if (n.callee.object?.name === 'ipcRenderer' && n.callee.property?.name === 'on' && n.arguments[0]?.value === 'mainResp') response = source.slice(n.arguments[1].start, n.arguments[1].end); } }); // NEW
function documentFixture(prefix) { // NEW
    const sent = [], forwarded = [], sandbox = { reqId: 1, documentRequestPrefix: 'trellis:' + prefix + ':', reqInfo: {}, fileChangedListeners: {}, ipcRenderer: { send: (_channel, payload) => sent.push({ ...payload }) }, window: { postMessage: value => forwarded.push(value) }, console }; // NEW
    const context = vm.createContext(sandbox); vm.runInContext(request, context); // NEW
    return { sent, forwarded, request: context.requestViaIPC, respond: vm.runInContext('(' + response + ')', context) }; // NEW
} // NEW
test('retired preload replies cannot resolve or expose data to the replacement document', () => { // NEW
    const old = documentFixture('old'), current = documentFixture('current'); let completed = 0; // NEW
    old.request({ action: 'trellisIdentity', method: 'getSession' }, () => {}, () => {}); current.request({ action: 'trellisIdentity', method: 'getStartupState' }, () => { completed++; }, () => {}); // NEW
    assert.notEqual(old.sent[0].reqId, current.sent[0].reqId); current.respond({}, { reqId: old.sent[0].reqId, data: { retired: true } }); assert.equal(completed, 0); assert.equal(current.forwarded.length, 0); // NEW
    current.respond({}, { reqId: current.sent[0].reqId, data: { ready: true } }); assert.equal(completed, 1); // NEW
}); // NEW
test('current callbacks, errors and legacy postMessage responses retain their existing behavior', () => { // NEW
    const d = documentFixture('current'); let message; d.request({ action: 'sample' }, () => {}, error => { message = error; }); d.respond({}, { reqId: d.sent[0].reqId, error: true, msg: 'Unavailable' }); assert.equal(message, 'Unavailable'); // NEW
    d.respond({}, { reqId: 42, data: { legacy: true } }); assert.equal(d.forwarded[0].reqId, 42); assert.equal(d.forwarded[0].data.legacy, true); // NEW
}); // NEW
test('explicit caller IDs cannot bypass document isolation for callback-owned requests', () => { // NEW
    const a = documentFixture('a'), b = documentFixture('b'); a.request({ reqId: 7, action: 'sample' }, () => {}, () => {}); b.request({ reqId: 7, action: 'sample' }, () => {}, () => {}); assert.notEqual(a.sent[0].reqId, b.sent[0].reqId); assert.match(b.sent[0].reqId, /^trellis:b:/); // NEW
}); // NEW
