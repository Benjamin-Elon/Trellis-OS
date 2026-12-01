/** Durable local uptime journal. Reports describe service operation, never remote readiness. */ // NEW
import path from 'node:path'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { signRecord } from './trellis-share-protocol.js'; // NEW
import { UPTIME_WINDOW } from './trellis-coordination-state.js'; // NEW

const HOUR = 3600000, MINUTE = 60000; // NEW

/** Clock ambiguity is unknown; a process restart accounts the known stopped interval as downtime. */ // NEW
export function createCoordinationUptime({ profile, deviceId, keys, writeAtomic, now = Date.now, monotonic = () => performance.now() }) { // NEW
    const filename = path.join(profile, 'coordination-uptime.json'); // NEW
    let previousRunning = true; let value, previousMono, previousWall, loading, queue = Promise.resolve(); // NEW
    async function load() { // NEW
        if (!loading) loading = (async () => { // NEW
            const saved = await readJson(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
            value = saved || { version: 1, deviceId, sequence: 0, at: now(), buckets: [] }; // NEW
            if (value.version !== 1 || value.deviceId !== deviceId || !Array.isArray(value.buckets) || value.buckets.length > 721 || !Number.isSafeInteger(value.sequence) || !Number.isSafeInteger(value.at)) throw new Error('Invalid local coordination uptime journal.'); // NEW
            previousWall = now(); previousMono = monotonic(); // NEW
            if (saved && previousWall >= value.at) add(value.at, previousWall, false); // NEW
            value.at = previousWall; // NEW
        })(); // NEW
        await loading; // NEW
    } // NEW
    function add(start, end, up) { // NEW
        start = Math.max(start, end - UPTIME_WINDOW); // NEW
        const buckets = new Map(value.buckets.map(item => [item.hour, item])); // NEW
        while (start < end) { // NEW
            const hour = Math.floor(start / HOUR) * HOUR, stop = Math.min(end, hour + HOUR), bucket = buckets.get(hour) || { hour, up: 0, covered: 0 }; // NEW
            const duration = Math.min(stop - start, HOUR - bucket.covered); bucket.covered += duration; if (up) bucket.up += duration; buckets.set(hour, bucket); start = stop; // NEW
        } // NEW
        value.buckets = [...buckets.values()].filter(item => item.hour + HOUR > end - UPTIME_WINDOW).sort((a, b) => a.hour - b.hour); // NEW
    } // NEW
    function sample(running) { // NEW
        const wall = now(), mono = monotonic(), elapsed = mono - previousMono, duration = wall - previousWall; // NEW
        if (duration >= 0 && elapsed >= 0 && Math.abs(duration - elapsed) <= 5000) add(previousWall, wall, running && previousRunning && duration <= 90000); // NEW
        previousRunning = running; previousWall = wall; previousMono = mono; value.at = Math.max(value.at, wall); // NEW
    } // NEW
    function run(operation) { const next = queue.then(operation); queue = next.catch(() => {}); return next; } // NEW
    return { // NEW
        tick(running = true) { return run(async () => { await load(); if (now() - value.at < MINUTE) return; sample(running); await writeAtomic(filename, JSON.stringify(value)); }); }, // NEW
        report(canvas, running = true) { return run(async () => { // NEW
            await load(); sample(running); value.sequence++; await writeAtomic(filename, JSON.stringify(value)); // NEW
            return signRecord({ version: 1, kind: 'coordination-uptime', shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId, sequence: value.sequence, at: value.at, buckets: structuredClone(value.buckets) }, keys.privateKey); // NEW
        }); }, // NEW
        stop() { return run(async () => { if (!value) return; sample(true); previousRunning = false; await writeAtomic(filename, JSON.stringify(value)); }); } // NEW
    }; // NEW
} // NEW
