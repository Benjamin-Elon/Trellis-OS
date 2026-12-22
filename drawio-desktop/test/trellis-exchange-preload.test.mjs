/** Run the production preload bridge, including the real main-response dispatcher. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import vm from 'node:vm'; // NEW
import { webcrypto } from 'node:crypto'; // NEW: the production preload runs with Chromium's Web Crypto API.

test('Exchange IPC preserves pre-submission classification, uncertainty, and its saved-plan preview bridge', async () => { // NEW
    const listeners = new Map(), bridges = new Map(), messages = []; // NEW
    const ipcRenderer = {
        async invoke(channel,value) { // NEW: the production preload initializes its loading connection on startup.
            assert.equal(channel,'trellisLoading'); assert.equal(value.method,'connect');
            return {ok:true};
        },
        on(name, listener) { const group = listeners.get(name) || []; group.push(listener); listeners.set(name, group); }, removeListener() {}, send(channel, value) { messages.push({ channel, value }); } }; // NEW
    const context = { require(name) { assert.equal(name, 'electron'); return { ipcRenderer, contextBridge: { exposeInMainWorld: (name, value) => bridges.set(name, value) } }; }, process: { type: 'renderer', platform: 'win32', versions: {} }, window: { addEventListener() {}, postMessage() {} }, console: { log() {}, error() {} } }; // CHANGE
    context.crypto = webcrypto; // NEW
    vm.runInNewContext(await fs.readFile(new URL('../src/main/electron-preload.js', import.meta.url), 'utf8'), context); // NEW
    const exchange = bridges.get('trellisExchange'); // NEW
    const seen = [];
    const matching = exchange.csaMatches({ projectId: 'diagram', year: 2027, mode: 'balanced' }, result => seen.push(result));
    const query = messages.at(-1).value;
    assert.equal(query.action, 'trellisExchange');
    assert.equal(query.method, 'csaMatches');
    assert.equal(query.payload.year, 2027);
    const directory = reqId => listeners.get('trellisCsaDirectory').forEach(receive => receive({}, { reqId, data: 'available' }));
    directory('retired-frame'); directory(query.reqId);
    assert.deepEqual(seen, ['available']);
    listeners.get('mainResp').forEach(receive => receive({}, { reqId: query.reqId, data: { offers: [] } }));
    assert.deepEqual(await matching, { offers: [] });
    directory(query.reqId);
    assert.equal(seen.length, 1);
    for (const code of ['EXCHANGE_OFFLINE', 'EXCHANGE_OUTCOME_UNCERTAIN']) { // NEW
        const pending = exchange.command({ kind: 'offer.publish', operationId: 'original-id', communityId: 'community' }), request = messages.at(-1).value; // NEW
        assert.equal(request.action, 'trellisExchange'); assert.equal(request.payload.operationId, 'original-id'); // NEW
        listeners.get('mainResp').forEach(receive => receive({}, { reqId: request.reqId, error: true, msg: 'Connection changed.', e: { code } })); // NEW
        await assert.rejects(pending, error => error.message === 'Connection changed.' && error.code === code); // NEW
    } // NEW
    const preview = bridges.get('trellisInventories').csaPreview({ garden: { diagramId: 'diagram', gardenId: 'garden' }, year: 2024 }), request = messages.at(-1).value; // NEW
    assert.equal(request.method, 'csaPreview'); assert.equal(request.payload.year, 2024); listeners.get('mainResp').forEach(receive => receive({}, { reqId: request.reqId, data: { year: 2024, sourceRevision: 'accepted' } })); // NEW
    assert.deepEqual(await preview, { year: 2024, sourceRevision: 'accepted' }); // NEW
    for (const method of ['procurementRead', 'procurementMatches', 'procurementCommand', 'procurementCatalogues', 'procurementPublish']) {
        const payload = { garden: { diagramId: 'diagram', gardenId: 'garden' }, year: 2026 }, pending = bridges.get('trellisInventories')[method](payload), request = messages.at(-1).value; // NEW
        assert.equal(request.method, method); assert.equal(request.payload.year, 2026); listeners.get('mainResp').forEach(receive => receive({}, { reqId: request.reqId, data: { accepted: true } })); assert.deepEqual(await pending, { accepted: true }); // NEW
    } // NEW
}); // NEW
