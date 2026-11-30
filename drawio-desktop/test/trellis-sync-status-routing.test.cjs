const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // NEW
const { parse } = require('@babel/parser'); // NEW
const traverse = require('@babel/traverse').default; // NEW

/** Execute the actual main-process delivery boundary with independently emitting transports. */ // NEW
function routingFixture() { // NEW
    const source = fs.readFileSync(path.join(__dirname, '../src/main/electron.js'), 'utf8'); // NEW
    const ast = parse(source, { sourceType: 'module' }), declaration = ast.program.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'notifySharingWindows'); // NEW
    const deliveries = [], paths = new Map(), bindings = new Map(); let session = { identityId: 'alice', generation: 4 }; // NEW
    const windows = [1, 2, 3].map(id => ({ webContents: { id, send(channel, value) { deliveries.push({ id, channel, value }); } } })); // NEW
    const transport = name => ({ listStatus: callerId => [{ diagramPath: name + '.drawio', callerId, state: 'upToDate' }] }); // NEW
    const legacy = transport('legacy'), alice = transport('alice'), bob = transport('bob'); // NEW
    for (const [id, service, identityId] of [[1, legacy], [2, alice, 'alice'], [3, bob, 'bob']]) { paths.set(id, id + '.drawio'); bindings.set(id, { service, identityId, path: paths.get(id), generation: 4 }); } // NEW
    const notify = vm.runInNewContext('(' + source.slice(declaration.start, declaration.end) + ')', { identityService: { session: () => session }, windowsRegistry: windows, sharingWindowServices: bindings, sharingWindowPaths: paths, canNotifyWindow: win => !win.destroyed }); // NEW
    return { notify, deliveries, paths, bindings, windows, legacy, alice, bob, setSession(value) { session = value; } }; // NEW
} // NEW

test('interleaved transport broadcasts reach only their currently bound windows', () => { // NEW
    const f = routingFixture(); // NEW
    for (const service of [f.alice, f.legacy, f.bob, f.alice]) f.notify(service); // NEW
    assert.deepEqual(f.deliveries.map(value => [value.id, value.value[0].diagramPath]), [[2, 'alice.drawio'], [1, 'legacy.drawio'], [2, 'alice.drawio']]); // NEW
    assert.ok(f.deliveries.every(value => value.channel === 'trellisShareStatus' && value.value[0].callerId === value.id)); // NEW
}); // NEW

test('document navigation, identity generations, disposal, and rebinding reject obsolete observations', () => { // NEW
    const f = routingFixture(); f.paths.set(2, 'next.drawio'); f.notify(f.alice); assert.equal(f.deliveries.length, 0); // NEW
    f.paths.set(2, '2.drawio'); f.setSession({ identityId: 'alice', generation: 5 }); f.notify(f.alice); assert.equal(f.deliveries.length, 0); // NEW
    f.bindings.get(2).generation = 5; f.notify(f.alice); assert.equal(f.deliveries.length, 1); // NEW
    f.setSession({ identityId: 'bob', generation: 5 }); f.notify(f.alice); assert.equal(f.deliveries.length, 1); // NEW
    f.bindings.set(2, { path: '2.drawio', identityId: 'bob', generation: 5, service: f.bob }); f.notify(f.alice); f.notify(f.bob); assert.equal(f.deliveries.length, 2); // NEW
    f.windows[1].destroyed = true; f.notify(f.bob); assert.equal(f.deliveries.length, 2); // NEW
    f.bindings.delete(1); f.notify(f.legacy); assert.equal(f.deliveries.length, 2); // NEW
}); // NEW

test('partial transport status still reports fresh computer counts independently of collaborator counts', () => { // NEW
    const source = fs.readFileSync(path.join(__dirname, '../src/main/trellis-syncthing-service.js'), 'utf8'); let declaration; // NEW
    traverse(parse(source, { sourceType: 'module' }), { noScope: true, FunctionDeclaration(entry) { if (entry.node.id.name === 'listStatus') declaration = entry.node; } }); // NEW
    const canvas = { shareId: 'garden', diagramPath: 'Garden.drawio', members: [{ deviceId: 'local', userId: 'alice' }, { deviceId: 'peer', userId: 'alice' }] }; // NEW
    const context = { registry: [canvas], statuses: new Map([['garden', { state: 'upToDate', connectedCollaborators: null }]]), sessions: new Map(), collaborationStores: new Map(), activityServices: new Map(), deviceId: 'local', runtimeReady: true, connectionSnapshot: { generation: 1, at: 0, connections: { peer: { connected: true } } }, lifecycleGeneration: 1, now: () => 0, lastError: '', SYNC_PROTOCOL: { garden: 5 }, readiness: new Map(), isProjectReady: () => false, syncCapabilities: {}, editingAvailability: () => ({}), projectExchangeAvailability: () => ({}), identitySync: null, localCanvases: [], localCanvasStatus() {} }; // NEW
    const status = vm.runInNewContext('(' + source.slice(declaration.start, declaration.end) + ')', context); // NEW
    assert.equal(status()[0].connectedPeers, 1); assert.equal(status()[0].connectedCollaborators, null); // NEW
    context.now = () => 10001; assert.equal(status()[0].connectedPeers, null); context.now = () => 0; context.connectionSnapshot.generation = 0; assert.equal(status()[0].connectedPeers, null); // NEW
    context.connectionSnapshot.generation = 1; context.connectionSnapshot.connections.peer.connected = false; assert.equal(status()[0].connectedPeers, 0); // NEW
    context.identitySync = { paused: true }; assert.equal(status()[0].paused, true); context.runtimeReady = false; assert.equal(status()[0].state, 'unavailable'); assert.equal(status()[0].connectedPeers, null); // NEW
}); // NEW
