/** Transport retirement must deliver the final directory state before removing its peers. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { createMetadataChannels } from '../src/main/trellis-metadata-channels.js'; // CHANGE
import { writeAtomic } from '../src/main/trellis-syncthing-service.js'; // CHANGE

test('a metadata-only recipient resumes after --paused without restoring a revoked or paused device', async t => {
    const profile=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-channel-resume-'));
    t.after(()=>fs.rmdir(profile));
    const config={folders:[],devices:['recipient','revoked','paused'].map(deviceID=>({deviceID,paused:true}))};
    const channels=createMetadataChannels({profile,isReady:()=>true,generation:()=>1,
        peerAllowed:peer=>peer!=='revoked',canConfigure:()=>true,scheduleConfiguration:work=>work(),
        api:async()=>config});
    const entries=await channels.load();
    entries.push({folderId:'active',devices:['recipient','revoked'],direction:'receiveonly'},
        {folderId:'other',devices:['paused'],paused:true});
    await channels.configureAll();
    assert.deepEqual(config.devices.map(d=>d.paused),[false,true,true]);
    assert.deepEqual(config.folders[0].devices,[{deviceID:'recipient'}]);
    assert.equal(config.folders[0].type,'receiveonly');
});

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

test('an unchanged registration retries a failed configuration PUT, then stops writing after confirmation', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-channel-retry-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const input = { kind: 'community', id: 'directory', directory: path.join(root, 'data'), devices: ['other'] };
    let attempts = 0;
    const channels = createMetadataChannels({
        profile: root, initialize: async () => {}, writeAtomic, isReady: () => true,
        generation: () => 1, canConfigure: () => true, scheduleConfiguration: task => task(),
        api: async (endpoint, method, config) => {
            if (method !== 'PUT') return { folders: [], devices: [], defaults: {} };
            assert.equal(config.folders[0].id, 'trellis-community-directory');
            if (++attempts === 1) throw new Error('transport unavailable');
        }
    });
    assert.equal((await channels.configure(input)).queued, true);
    assert.deepEqual(await channels.configure(input), { ok: true });
    assert.deepEqual(await channels.configure(input), { ok: true });
    assert.equal(attempts, 2);
});

test('Pause All waits for a pending registration and pauses that channel on disk and in the daemon', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-channel-pause-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    let started, release, lastConfig;
    const writing = new Promise(resolve => { started = resolve; });
    const pendingWrite = new Promise(resolve => { release = resolve; });
    const channels = createMetadataChannels({
        profile: root, initialize: async () => {}, isReady: () => true,
        generation: () => 1, canConfigure: () => true, scheduleConfiguration: task => task(),
        writeAtomic: async (filename, data) => {
            if (JSON.parse(data)[0]?.paused === false) { started(); await pendingWrite; }
            await writeAtomic(filename, data);
        },
        api: async (endpoint, method, config) => {
            if (method !== 'PUT') return { folders: [], devices: [], defaults: {} };
            lastConfig = config;
        }
    });
    const registration = channels.configure({ kind: 'community', id: 'shared', directory: path.join(root, 'data'), devices: ['other'] });
    await writing;
    const pausing = channels.pause(true);
    await new Promise(resolve => setImmediate(resolve));
    release();
    await Promise.all([registration, pausing]);
    assert.equal((await channels.load())[0].paused, true);
    assert.equal(JSON.parse(await fs.readFile(path.join(root, 'metadata-channels.json')))[0].paused, true);
    assert.equal(lastConfig.folders[0].paused, true);
});

test('metadata scans only announce a current index inside an active channel', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-index-hint-'));
    t.after(() => fs.rmdir(root));
    const scans = [];
    let paused = false;
    const channels = createMetadataChannels({
        profile: root, isReady: () => true, isPaused: () => paused, canConfigure: () => true,
        api: async (endpoint, method) => { scans.push([endpoint, method]); }
    });
    const active = { folderId: 'trellis-community-group', directory: path.join(root, 'group'), devices: ['remote'] };
    const request = { folderId: 'trellis-access-request-r', directory: path.join(root, 'request'), devices: ['remote'] };
    (await channels.load()).push(active, request);
    const marker = path.join(active.directory, 'requests/current/sender.json');
    await channels.announceIndex(marker);
    await channels.announceIndex(path.join(request.directory, 'messages/current/sender.json'));
    await channels.announceIndex(path.join(active.directory, 'messages/current/sender.json'));
    await channels.announceIndex(path.join(root, 'private/current/sender.json'));
    await channels.announceIndex(path.join(active.directory, 'requests/old.json'));
    paused = true; await channels.announceIndex(marker);
    paused = false; active.disabled = true; await channels.announceIndex(marker);
    active.disabled = false; active.paused = true; await channels.announceIndex(marker);
    assert.deepEqual(scans, [
        ['db/scan?folder=trellis-community-group&sub=requests%2Fcurrent%2Fsender.json', 'POST'],
        ['db/scan?folder=trellis-access-request-r&sub=messages%2Fcurrent%2Fsender.json', 'POST']
    ]);
});
