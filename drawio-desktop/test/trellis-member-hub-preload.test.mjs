/** Exercise the production renderer boundary, including typed failures and listener cleanup. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import vm from 'node:vm'; // NEW
import crypto from 'node:crypto'; // NEW

test('Member hub bridge exposes approved operations without native crypto or background submission methods', async () => { // NEW
    const listeners = new Map(), bridges = new Map(), messages = [];
    const ipcRenderer = { invoke: async (channel, value) => { assert.equal(channel, 'trellisLoading'); assert.equal(value.method, 'connect'); return { ok: true }; }, on(name, listener) { const group = listeners.get(name) || []; group.push(listener); listeners.set(name, group); }, removeListener(name, listener) { listeners.set(name, listeners.get(name).filter(value => value !== listener)); }, send(channel, value) { messages.push({ channel, value }); } }; // CHANGE: production preload connects the existing loading service before exposing messaging.
    const context = { crypto: crypto.webcrypto, require(name) { assert.equal(name, 'electron'); return { ipcRenderer, contextBridge: { exposeInMainWorld: (name, value) => bridges.set(name, value) } }; }, process: { type: 'renderer', platform: 'win32', versions: {} }, window: { addEventListener() {}, postMessage() {} }, console: { log() {}, error() {} } }; // CHANGE: production Electron provides Web Crypto to the isolated preload.
    vm.runInNewContext(await fs.readFile(new URL('../src/main/electron-preload.js', import.meta.url), 'utf8'), context);
    const bridge = bridges.get('trellisMemberHub'); assert.equal(bridge.poll, undefined); assert.equal(bridge.memberGrant, undefined); assert.equal(bridge.sourceChanged, undefined); assert.equal(bridge.onDiagnostic, undefined); // CHANGE: source invalidation and diagnostics remain main-process-only.
    assert.equal(bridges.get('trellisInventories').privateRoutes, undefined); assert.equal(bridges.get('trellisInventories').activityRow, undefined); // CHANGE: Activity-only discovery cannot be selected through renderer inventory IPC.
    assert.equal(bridges.get('trellisShare').exchangeRoutes, undefined); assert.equal(bridges.get('trellisShare').exchangeActivity, undefined); // CHANGE
    for (const method of ['beginEdit', 'renewEdit', 'endEdit', 'directory', 'memberDetails', 'renameConversation', 'answerInquiry', 'messageDraft']) {
        const pending = bridge[method]({ expectedIdentityId: 'alice', messageId: 'message', sessionId: 'session' }), request = messages.at(-1).value;
        assert.equal(request.method, method); assert.equal(request.payload.messageId, 'message');
        for (const receive of listeners.get('mainResp')) receive({}, { reqId: request.reqId, data: { state: 'accepted' } });
        await pending;
    } // CHANGE
    const pending = bridge.send({ expectedIdentityId: 'alice', operationId: 'same-send', text: 'Hello' }), request = messages.at(-1).value;
    assert.equal(request.action, 'trellisMemberHub'); assert.equal(request.method, 'send'); assert.equal(request.payload.operationId, 'same-send');
    for (const receive of listeners.get('mainResp')) receive({}, { reqId: request.reqId, error: true, msg: 'Identity changed', e: { code: 'MEMBER_IDENTITY_CHANGED' } });
    await assert.rejects(pending, error => error.code === 'MEMBER_IDENTITY_CHANGED');
    let notices = 0; const unsubscribe = bridge.onStatus(() => notices++); listeners.get('trellisMemberHubStatus')[0]({}, { privateText: 'Never forwarded' }); assert.equal(notices, 1); unsubscribe(); assert.equal(listeners.get('trellisMemberHubStatus').length, 0);
}); // NEW
