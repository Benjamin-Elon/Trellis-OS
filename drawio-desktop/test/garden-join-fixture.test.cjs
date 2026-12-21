/** Fixture discovery must not overwrite production configuration published during its REST read. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // CHANGE
const fixturePath = path.join(__dirname, 'helpers/garden-join-production-electron.cjs'); // CHANGE
const os = require('node:os'); // CHANGE

test('join discovery preserves concurrent folder updates and skips unchanged peer addresses', async () => { // CHANGE
    const source = fs.readFileSync(fixturePath, 'utf8'), begin = source.indexOf('async function nativeTransport(peer)'), end = source.indexOf('\nasync function run()', begin); // CHANGE
    assert.ok(begin >= 0 && end > begin, 'The actual native discovery function must be exercised.'); // CHANGE
    let config = { devices: [{ deviceID: 'peer', addresses: ['dynamic'], name: 'Keep device settings' }], folders: [{ id: 'existing' }], options: { listenAddresses: ['quic://0.0.0.0:22000'] } }, changes = 0, productionUpdated = false; // CHANGE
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
    const peer = { deviceId: 'peer', address: 'quic://127.0.0.1:22001' }, result = await transport(peer); // CHANGE
    assert.equal(result.deviceId, 'local'); assert.equal(result.address, 'quic://127.0.0.1:22000'); // CHANGE
    assert.deepEqual(config.folders.map(folder => folder.id), ['existing', 'concurrent-production-folder']); // CHANGE
    assert.deepEqual(config.devices[0], { deviceID: 'peer', addresses: [peer.address], numConnections: 1, name: 'Keep device settings' }); // CHANGE
    await transport(peer); assert.equal(changes, 1, 'An unchanged address must not issue another configuration write.'); // CHANGE
    assert.ok(requests.every(request => request.bounded), 'Every native REST observation must terminate.'); // CHANGE
}); // CHANGE

for (const [name, diagnostics, failed] of [ // CHANGE
    ['join cleanup rejects an unconfirmed owned daemon exit and preserves its profile', 'A Trellis-owned Syncthing process did not exit after forced termination.', true], // CHANGE
    ['join cleanup removes its validated profile after clean app and daemon exit', '', false] // CHANGE
]) test(name, async () => { // CHANGE
    const source = fs.readFileSync(path.join(__dirname, 'trellis-garden-join-electron.test.cjs'), 'utf8'), marker = source.indexOf('t.after(async () => {'), begin = marker + 't.after('.length, end = source.indexOf('\n    });', begin); // CHANGE
    assert.ok(marker >= 0 && end > begin, 'Exercise the actual native join cleanup hook.'); // CHANGE
    const profile = path.join(os.tmpdir(), 'trellis-garden-join-electron-cleanup-fixture'), removed = [], notes = []; let stopped = 0; // CHANGE
    const cleanup = vm.runInNewContext('(() => { let disposing = false; return ' + source.slice(begin, end + 6) + '; })()', { // CHANGE
        profiles: [profile], clients: [{ stop: async () => { stopped++; } }], project: path.join(os.tmpdir(), 'fixture-project'), assert, path, os, process: { env: {} }, AggregateError, // CHANGE
        t: { diagnostic: note => notes.push(note) }, fs: { mkdir: async () => {}, copyFile: async () => {}, readFile: async () => diagnostics, rm: async target => removed.push(target) } // CHANGE
    }); // CHANGE: filesystem stubs verify preservation without touching an actual profile.
    if (failed) await assert.rejects(cleanup(), error => error.name === 'AggregateError' && error.errors.some(item => /daemon.*shutdown|shutdown.*daemon/i.test(item.message))); // CHANGE
    else await cleanup(); // CHANGE
    assert.equal(stopped, 1); assert.deepEqual(removed, failed ? [] : [profile]); // CHANGE
    if (failed) assert.ok(notes.some(note => note.includes('Preserved join profile'))); // CHANGE
}); // CHANGE
