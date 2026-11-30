/** Bound a real transport startup in a disposable profile; emit phases, never credentials or payloads. */ // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { spawn } from 'node:child_process'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { createSyncthingService } from '../../src/main/trellis-syncthing-service.js'; // NEW

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-creation-diagnostic-')), started = performance.now(), children = new Set(); // NEW
const phase = (name, fields = {}) => console.log(JSON.stringify({ phase: name, elapsedMs: Math.round(performance.now() - started), ...fields })); // NEW
const service = createSyncthingService({ // NEW
    profilePath: path.join(root, 'transport'), userDataPath: root, documentsPath: path.join(root, 'documents'), // NEW
    binaryRoot: fileURLToPath(new URL('../../vendor/syncthing', import.meta.url)), setStartup: async () => {}, // NEW
    spawn(executable, args, options) { // NEW
        phase('spawn:' + args[0]); const child = spawn(executable, args, options); children.add(child); // NEW
        child.once('spawn', () => phase('spawned:' + args[0])); // NEW
        child.once('error', error => phase('child:error', { code: error.code })); // NEW
        child.once('exit', code => { children.delete(child); phase('child:exit', { code }); }); // NEW
        return child; // NEW
    }, // NEW
    async fetch(url, options) { // NEW
        const endpoint = new URL(url).pathname; phase('request:' + endpoint); // NEW
        try { const response = await fetch(url, options); phase('response:' + endpoint, { status: response.status }); return response; } // NEW
        catch (error) { phase('request:error', { code: error.code || error.name }); throw error; } // NEW
    } // NEW
}); // NEW
let timer; // NEW
try { // NEW
    phase('startup:begin'); // NEW
    await Promise.race([service.start(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Diagnostic startup deadline')), 30000); })]); // NEW
    phase('startup:ready'); // NEW
} catch (error) { phase('startup:failed', { reason: error.message }); process.exitCode = 1; } // NEW
finally { // NEW
    clearTimeout(timer); // NEW
    try { await service.stop(); } catch (error) { phase('shutdown:failed', { reason: error.message }); process.exitCode = 1; } // NEW
    const alive = [...children].filter(child => child.exitCode == null && child.signalCode == null); // NEW
    if (!alive.length) await fs.rm(root, { recursive: true, force: true }); // NEW
    phase('cleanup', { ownedChildrenAlive: alive.length }); // NEW
} // NEW
