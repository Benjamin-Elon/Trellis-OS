/** Transport retirement must deliver the final directory state before removing its peers. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { createMetadataChannels } from '../src/main/trellis-metadata-channels.js'; // CHANGE
import { writeAtomic } from '../src/main/trellis-syncthing-service.js'; // CHANGE

test('community peer removal waits for complete transport delivery and retries after restart', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-channel-retirement-')); // CHANGE
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    let complete = false; const calls = [], config = { folders: [], devices: [], defaults: {} }; // CHANGE
    const options = { profile: root, initialize: async () => {}, start: async () => {}, writeAtomic, isReady: () => true, generation: () => 1, canConfigure: () => true, scheduleConfiguration: task => task(), api: async (endpoint, method, data) => { calls.push(endpoint); if (endpoint === 'config') { if (method === 'PUT') Object.assign(config, data); return structuredClone(config); } if (endpoint.startsWith('db/completion')) return { remoteState: 'valid', completion: complete ? 100 : 50, needItems: complete ? 0 : 1 }; return {}; } }; // CHANGE
    const input = { kind: 'community', id: 'directory', directory: path.join(root, 'data'), devices: ['local', 'departing'] }; // CHANGE
    let channels = createMetadataChannels(options); await channels.configure(input); // CHANGE
    assert.equal((await channels.configure({ ...input, devices: ['local'] })).queued, true); // CHANGE
    assert.deepEqual(config.folders[0].devices.map(device => device.deviceID), ['departing', 'local']); // CHANGE
    channels = createMetadataChannels(options); complete = true; await channels.configure({ ...input, devices: ['local'] }); // CHANGE
    assert.deepEqual(config.folders[0].devices.map(device => device.deviceID), ['local']); assert.ok(calls.some(endpoint => endpoint.startsWith('db/scan?'))); // CHANGE
}); // CHANGE

/** A routing page adds connectivity without replacing peers learned from another authenticated page. */ // NEW
test('paged private channel peers merge across restart and an explicit complete set can replace them', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-channel-pages-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-channel-pages-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const options = { profile: root, initialize: async () => {}, start: async () => {}, writeAtomic, isReady: () => false, canConfigure: () => false, api: async () => ({}) }; // NEW
    const input = { kind: 'exchange', id: 'csa', directory: path.join(root, 'data'), devices: ['local', 'page-one'], mergeDevices: true }; // NEW
    await createMetadataChannels(options).configure(input); // NEW
    const channels = createMetadataChannels(options); await channels.configure({ ...input, devices: ['local', 'page-two'] }); // NEW
    assert.deepEqual((await channels.load())[0].devices, ['local', 'page-one', 'page-two']); // NEW
    await channels.configure({ ...input, mergeDevices: false, devices: ['local', 'page-two'] }); // NEW
    assert.deepEqual((await channels.load())[0].devices, ['local', 'page-two']); // NEW
}); // NEW
