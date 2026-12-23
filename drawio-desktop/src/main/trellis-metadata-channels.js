/** Durable allowlisted metadata folders; private identity folders are never reused for community peers. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { canonical, safeId } from './trellis-share-protocol.js'; // NEW

export function createMetadataChannels({ profile, initialize, start, api, writeAtomic, isReady, isPaused, peerAllowed, generation, canConfigure, deviceAddresses, scheduleConfiguration }) { // CHANGE
    const filename = path.join(profile, 'metadata-channels.json'); // NEW
    let channels, queue = Promise.resolve(), desired = 0, applied = 0; // NEW
    async function load() { // NEW
        if (!channels) channels = await fs.readFile(filename, 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // NEW
        if (!Array.isArray(channels)) throw new Error('Invalid metadata channel registry.'); // NEW
        return channels; // NEW
    } // NEW
    async function configureNow() { // CHANGE
        if (!isReady()) return; // NEW
        const currentGeneration = generation(), revision = desired, config = await api('config'); // NEW
        for (const channel of await load()) { // NEW
            const devices = channel.devices.filter(peer => peerAllowed?.(peer) !== false); // NEW
            // Syncthing starts with --paused. A directory-only peer might have
            // no remaining project or identity folder to resume its device.
            for (const peer of devices) {
                let device = config.devices.find(d => d.deviceID === peer);
                if (!device) {
                    device = { ...(config.defaults?.device || {}), deviceID: peer, addresses: ['dynamic'],
                        paused:true, introducer:false, autoAcceptFolders:false };
                    config.devices.push(device);
                }
                if (deviceAddresses) device.addresses = deviceAddresses(peer);
                if (!channel.disabled && !channel.paused && !isPaused?.()) device.paused = false;
            }
            const folder = { ...(config.defaults?.folder || {}), id: channel.folderId, path: channel.directory, label: channel.label, type: 'sendreceive', paused: channel.paused || channel.disabled, devices: devices.map(deviceID => ({ deviceID })), fsWatcherEnabled: true, fsWatcherDelayS: 1, rescanIntervalS: 300, maxConflicts: -1 }; // CHANGE
            const index = config.folders.findIndex(f => f.id === channel.folderId); // NEW
            if (channel.direction) folder.type = channel.direction;
            if (index < 0) config.folders.push(folder); else config.folders[index] = { ...config.folders[index], ...folder }; // NEW
        } // NEW
        if (generation() !== currentGeneration || !canConfigure()) return; // NEW
        await api('config', 'PUT', config);
        if (generation() === currentGeneration) applied = revision;
    } // NEW
    const configureAll = () => scheduleConfiguration(configureNow); // NEW: share the garden/identity configuration mutex.
    function enqueue(operation) {
        const result = queue.then(operation);
        queue = result.catch(() => {});
        return result;
    }
    /** The caller supplies an internal path; renderer payloads never reach this method directly. */ // NEW
    async function configure(input) { // NEW
        return enqueue(async () => {
            await initialize(); const entries = await load(), id = safeId(input.id), folderId = 'trellis-' + input.kind + '-' + id; // NEW
            if (!['community', 'access-request', 'exchange', 'field', 'revocation', 'project-role'].includes(input.kind) || !Array.isArray(input.devices) || input.devices.length > 512 || input.devices.some(d => typeof d !== 'string' || !d)) throw new Error('Invalid metadata channel.');
            const previous = entries.find(c => c.folderId === folderId), next = { folderId, directory: path.resolve(input.directory), label: input.kind === 'community' ? 'Trellis garden community' : input.kind === 'exchange' ? 'Trellis private agreement' : 'Trellis private access request', devices: [...new Set([...(input.kind === 'exchange' && input.mergeDevices === true ? previous?.devices || [] : []), ...input.devices])].sort(), disabled: !!input.disabled, paused: previous?.paused ?? !!isPaused?.() }; // CHANGE: newly registered channels inherit Pause All.
            if (previous && previous.directory !== next.directory) throw new Error('Metadata channel path cannot change.'); // NEW
            if (input.kind === 'revocation' || input.kind === 'project-role') {
                if (next.devices.length !== 1) throw Error('A private project channel requires exactly one remote device.');
                next.direction = input.outgoing ? 'sendonly' : 'receiveonly';
                next.label = input.kind === 'revocation' ? 'Trellis project access changes' : 'Trellis project roles';
            }
            // CHANGE: retain an outgoing community connection until its final accepted files have arrived.
            const removed = previous && !previous.disabled ? previous.devices.filter(device => peerAllowed?.(device) !== false && (next.disabled || !next.devices.includes(device))) : []; // CHANGE
            if (input.kind === 'community' && removed.length && previous.paused) return { ok: true, queued: true, reason: 'Resume synchronization to deliver the final community state.' }; // CHANGE
            if (input.kind === 'community' && removed.length && isReady()) { // CHANGE
                try { // CHANGE
                    await api('db/scan?folder=' + encodeURIComponent(folderId), 'POST'); // CHANGE
                    for (const device of removed) { // CHANGE
                        const delivery = await api('db/completion?folder=' + encodeURIComponent(folderId) + '&device=' + encodeURIComponent(device)); // CHANGE
                        if (delivery.remoteState !== 'notSharing' && !(delivery.remoteState === 'valid' && delivery.completion === 100 && delivery.needItems === 0)) return { ok: true, queued: true, reason: 'Delivering the final community state before disconnecting.' }; // CHANGE
                    } // CHANGE
                } catch (error) { return { ok: true, queued: true, reason: error.message }; } // CHANGE
            } // CHANGE
            // A durable intent does not confirm that the daemon accepted it. Retry a failed
            // PUT on the next maintenance pass, even if the intended devices are unchanged.
            if (canonical(previous || null) !== canonical(next)) {
                await fs.mkdir(next.directory, { recursive: true, mode: 0o700 });
                const updated = previous ? entries.map(item => item === previous ? next : item) : [...entries, next];
                await writeAtomic(filename, JSON.stringify(updated));
                if (previous) Object.assign(previous, next); else entries.push(next);
                desired++;
            }
            if (desired === applied) return { ok: true };
            if (!canConfigure()) return { ok: true, queued: true };
            try {
                if (!isReady()) await start(); else await configureAll();
                return desired === applied ? { ok: true } : { ok: true, queued: true };
            }
            catch (error) { return { ok: true, queued: true, reason: error.message }; } // NEW
        }); // NEW
    }
    function pause(paused) {
        return enqueue(async () => {
            const entries = await load();
            await writeAtomic(filename, JSON.stringify(entries.map(channel => ({ ...channel, paused: !!paused }))));
            for (const channel of entries) channel.paused = !!paused;
            desired++;
            await configureAll();
        });
    }
    // Wake the watcher only for a newly signed public index in a registered channel.
    // Private identity indexes, paused folders and historical files are never scanned here.
    async function announceIndex(filename) {
        if (!isReady() || !canConfigure() || isPaused?.()) return;
        const base = path.dirname(path.dirname(path.dirname(filename)));
        const channel = (await load()).find(item => item.directory === base);
        if (!channel || channel.paused || channel.disabled || !isReady() || !canConfigure() || isPaused?.()) return;
        const relative = path.relative(base, filename).split(path.sep).join('/');
        if (!/^(requests|endpoints|messages|policies)\/current\/[A-Za-z0-9_-]{1,128}\.json$/.test(relative)) return;
        const prefix = /^(requests|endpoints)\//.test(relative) ? 'trellis-community-' : 'trellis-access-request-';
        if (!channel.folderId.startsWith(prefix)) return;
        await api('db/scan?folder=' + encodeURIComponent(channel.folderId) + '&sub=' + encodeURIComponent(relative), 'POST');
    }
    return { load, configure, configureAll, pause, announceIndex }; // NEW
} // NEW
