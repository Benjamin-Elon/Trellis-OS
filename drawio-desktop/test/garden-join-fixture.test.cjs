/** Fixture discovery must not overwrite production configuration published during its REST read. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // CHANGE
const fixturePath = path.join(__dirname, 'helpers/garden-join-production-electron.cjs'); // CHANGE

test('join discovery preserves concurrent folder updates and skips unchanged peer addresses', async () => { // CHANGE
    const source = fs.readFileSync(fixturePath, 'utf8'), begin = source.indexOf('async function nativeTransport(peer)'), end = source.indexOf('\nasync function run()', begin); // CHANGE
    assert.ok(begin >= 0 && end > begin, 'The actual native discovery function must be exercised.'); // CHANGE
    let config = { devices: [{ deviceID: 'peer', addresses: ['dynamic'], name: 'Keep device settings' }], folders: [{ id: 'existing' }], options: { listenAddresses: ['tcp://0.0.0.0:22000'] } }, changes = 0, productionUpdated = false; // CHANGE
    const requests = []; // CHANGE
    const fetch = async (url, options) => { // CHANGE: emulate Syncthing configuration replacement and scoped patch semantics.
        const endpoint = new URL(url).pathname, method = options.method || 'GET'; requests.push({ endpoint, method, bounded: !!options.signal }); // CHANGE
        if (endpoint === '/rest/config' && method === 'GET') { // CHANGE
            const snapshot = structuredClone(config); // CHANGE
            if (!productionUpdated) { config.folders.push({ id: 'concurrent-production-folder' }); productionUpdated = true; } // CHANGE: production adds a managed folder after the fixture reads configuration.
            return { ok: true, json: async () => snapshot }; // CHANGE
        } // CHANGE
        if (endpoint === '/rest/config' && method === 'PUT') { config = JSON.parse(options.body); changes++; return { ok: true }; } // CHANGE: the previous whole-config implementation loses the concurrent folder here.
        if (endpoint === '/rest/config/devices/peer' && method === 'PATCH') { Object.assign(config.devices[0], JSON.parse(options.body)); changes++; return { ok: true }; } // CHANGE
        if (endpoint === '/rest/system/status') return { ok: true, json: async () => ({ myID: 'local' }) }; // CHANGE
        throw new Error('Unexpected fixture REST operation: ' + method + ' ' + endpoint); // CHANGE
    }; // CHANGE
    const transport = vm.runInNewContext('(' + source.slice(begin, end) + '\n)', { path, app: { getPath: () => '/fixture' }, nativePort: '8384', evaluate: async () => ({ identityId: 'identity' }), AbortSignal, fetch, fs: { existsSync: () => false, readFileSync: filename => filename.endsWith('api-key') ? 'fixture-key' : '<gui><address>127.0.0.1:8384</address></gui>' } }); // CHANGE: preserve the fixture's final end-of-line comment when evaluating its actual function.
    const peer = { deviceId: 'peer', address: 'tcp://127.0.0.1:22001' }, result = await transport(peer); // CHANGE
    assert.equal(result.deviceId, 'local'); assert.equal(result.address, 'tcp://127.0.0.1:22000'); // CHANGE
    assert.deepEqual(config.folders.map(folder => folder.id), ['existing', 'concurrent-production-folder']); // CHANGE
    assert.deepEqual(config.devices[0], { deviceID: 'peer', addresses: [peer.address], name: 'Keep device settings' }); // CHANGE
    await transport(peer); assert.equal(changes, 1, 'An unchanged address must not issue another configuration write.'); // CHANGE
    assert.ok(requests.every(request => request.bounded), 'Every native REST observation must terminate.'); // CHANGE
}); // CHANGE
