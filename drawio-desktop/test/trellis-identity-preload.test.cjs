const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/main/electron-preload.js'), 'utf8');
function preload() {
    const ipcRenderer = new EventEmitter(), errors = [];
    let identity;
    vm.runInNewContext(source.slice(source.indexOf('function identitySubscriptions('),
        source.indexOf("contextBridge.exposeInMainWorld('trellisGardenJoin'")), {
        ipcRenderer, contextBridge: { exposeInMainWorld(name, api) { identity = api; } },
        console: { error: (...args) => errors.push(args) }
    });
    return { ipcRenderer, identity, errors };
}

for (const [method, channel] of [['onStatus', 'trellisIdentityStatus'], ['onLocked', 'trellisIdentityLocked']]) {
    test(method + ' shares one native listener and releases it after the final unsubscribe', () => {
        const { identity, ipcRenderer } = preload(), calls = [];
        const status = { session: null, reason: 'lock' };
        const fire = () => ipcRenderer.emit(channel, { sender: 'private' }, status);
        assert.equal(ipcRenderer.listenerCount(channel), 0);
        const off = Array.from({ length: 25 }, (_, i) => identity[method]((...args) => calls.push([i, ...args])));
        assert.equal(ipcRenderer.listenerCount(channel), 1);
        fire();
        assert.deepEqual(calls, off.map((_, i) => method === 'onStatus' ? [i, status] : [i]));
        calls.length = 0;
        off.slice(1).forEach(remove => { remove(); remove(); });
        fire();
        assert.deepEqual(calls, [method === 'onStatus' ? [0, status] : [0]]);
        off[0]();
        assert.equal(ipcRenderer.listenerCount(channel), 0);
        const callback = () => calls.push('again');
        const first = identity[method](callback), second = identity[method](callback);
        first(); off[0](); fire();
        assert.equal(calls.length, 2);
        second();
        assert.equal(ipcRenderer.listenerCount(channel), 0);
    });
}

test('identity events isolate subscriber failures and respect disposal during delivery', async () => {
    const { identity, ipcRenderer, errors } = preload(), calls = [];
    identity.onStatus(() => { remove(); throw Error('sync'); });
    identity.onStatus(async () => { throw Error('async'); });
    const remove = identity.onStatus(() => calls.push('stale'));
    identity.onStatus(() => calls.push('current'));
    identity.onLocked(() => calls.push('locked'));
    ipcRenderer.emit('trellisIdentityStatus', {}, { session: null });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ['current']);
    assert.deepEqual(errors.map(args => args.at(-1).message), ['sync', 'async']);
});
