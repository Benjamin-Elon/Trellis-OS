/** Bounded single-flight Electron rendering shared by desktop and scoped hosting. Jobs never receive native keys or file-write capabilities. */ // NEW
import { spawn } from 'node:child_process'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { waitUntil } from './trellis-service-work.js'; // NEW
import { LIMITS } from './trellis-input-policy.js'; // NEW
import { digest, inspectDiagram } from './trellis-share-protocol.js'; // NEW
import { sharedPermissionPolicy } from './trellis-permission-policy.js'; // CHANGE
import '../../drawio/src/main/webapp/js/trellis-field-protocol.js'; // NEW
const protocol = globalThis.TrellisFieldProtocol; // NEW

export function validateFieldJob(input) { // NEW
    if (!input || input.version !== 1 || typeof input.xml !== 'string' || Buffer.byteLength(input.xml) > LIMITS.diagram || !Array.isArray(input.packages) || input.packages.length > 256 || input.acceptedHash !== digest(input.xml)) throw Error('Invalid accepted field job.'); // NEW
    for (const name of ['id', 'identityId', 'workerId', 'diagramId', 'deviceId']) protocol.identifier(input[name], name); // NEW
    const parsed = inspectDiagram(input.xml), users = parsed.store.users || []; // NEW
    if (!users.some(user => user.id === input.workerId && user.portableIdentityId === input.identityId && !user.disabled)) throw Error('The field worker is not an active project user.'); // NEW
    for (const value of input.packages) { const packet = protocol.validateUpdates(value); if (packet.workerId !== input.workerId || packet.diagramId !== input.diagramId) throw Error('Field job contains another worker’s updates.'); } // NEW
    if (Buffer.byteLength(JSON.stringify(input)) > LIMITS.diagram + 64 * 1024 * 1024) throw Error('Field job exceeds its resource limit.'); // NEW
    const pageIds = new Map(parsed.document.pages.map(page => [page.doc, page.container?.getAttribute('id') || ''])), locations = new Map(), ambiguous = new Set(); // NEW
    for (const cell of parsed.cells) { const id = cell.node.getAttribute('trellis_field_object_id'); if (!id) continue; if (locations.has(id)) ambiguous.add(id); else locations.set(id, pageIds.get(cell.node.ownerDocument)); } // NEW
    const captured = structuredClone(input); captured.policy = { ...sharedPermissionPolicy(parsed), diagramId: input.diagramId }; captured.pageIds = parsed.document.pages.map(page => page.container?.getAttribute('id') || ''); captured.objectPages = Object.fromEntries(locations); captured.ambiguousObjects = [...ambiguous]; return captured; // CHANGE: reuse the interactive accepted policy, including team memberships, for every worker page.
} // NEW

export function createFieldWorker({ executable, packaged = false, entry = fileURLToPath(new URL('./trellis-field-worker-main.cjs', import.meta.url)), spawnProcess = spawn, maxQueue = 16, timeoutMs = 180000 } = {}) { // CHANGE: measured cold production startup needs a bounded three-minute budget; concurrency and memory limits stay unchanged.
    let queue = [], active = null, stopping = false, stopWaiters = []; // NEW
    if (!executable) throw Error('An Electron rendering executable is required.'); // NEW
    /** Settle only after the owned process exits; a result alone never proves child cleanup. */ // NEW
    async function next() { // CHANGE
        if (active || stopping || !queue.length) { if (!active && stopping) { for (const resolve of stopWaiters.splice(0)) resolve({ ok: true }); } return; } // NEW
        const task = queue.shift(), env = Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|DISPLAY|XAUTHORITY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|LANG|LC_[A-Z_]+)$/i.test(name))); active = { kill() {} }; // CHANGE: rendering inherits runtime requirements without personal tokens or service credentials. // CHANGE
        let profile, child; // NEW
        try { // NEW
            profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-field-worker-')); env.TRELLIS_FIELD_WORKER_PROFILE = profile; // NEW
            if (stopping) throw Error('Field processing stopped before launch.'); // NEW
            // The host and Electron can use different V8 wire versions. Field jobs carry JSON data, including base64 assets.
            child = spawnProcess(executable, packaged ? ['--trellis-field-worker'] : [entry], { env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'json' }); // CHANGE: installed applications use their normal ASAR entry point with production fuses intact.
        } catch (error) { if (profile) await fs.rm(profile, { recursive: true, force: true }); active = null; task.reject(error); void next(); return; } // NEW
        active = child; let result, failure, received = false; // NEW
        const terminate = () => { // NEW
            if (!Number.isSafeInteger(child.pid) || child.pid < 1) return child.kill(); // NEW
            if (process.platform === 'win32') { const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); killer.on('error', () => child.kill()); } // NEW
            else { try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') child.kill('SIGKILL'); } } // NEW
        }; // NEW
        active = { kill: terminate }; // NEW
        const timer = setTimeout(() => { failure = Error('Field processing exceeded its deadline.'); terminate(); }, timeoutMs); // CHANGE // NEW
        child.stderr?.resume(); // NEW: drain diagnostics without logging project contents.
        child.on('message', value => { // NEW
            if (value?.ready && !received) { received = true; child.send(task.input); return; } // NEW
            if (value?.result) { result = value.result; if (result.error) failure = Object.assign(Error(result.error), { workerStack: typeof result.stack === 'string' ? result.stack.slice(0, 12000) : '' }); } // CHANGE
        }); // NEW
        child.on('error', error => { failure = error; }); // NEW
        child.on('close', async code => { // CHANGE
            clearTimeout(timer); // CHANGE
            try { // NEW
                await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); // NEW: cleanup follows confirmed process exit and is part of job completion.
                if (failure) throw failure;
                if (code !== 0 || !result || result.id !== task.input.id || result.savedHash !== digest(result.xml)) {
                    if (process.env.TRELLIS_MEMBERSHIP_TRACE === '1') console.log('MEMBERSHIP '+JSON.stringify({phase:'worker',time:Date.now(),code,received,result:!!result,matched:result?.id===task.input.id})); // NEW
                    throw Error('Field renderer exited without a complete verified result.');
                }
                protocol.validateWork(result.work); if (result.work.diagramId !== task.input.diagramId || result.work.workerId !== task.input.workerId || Buffer.byteLength(result.xml) > LIMITS.diagram) throw Error('Field renderer changed its assigned scope.'); // NEW
                task.resolve(result); // NEW
            } catch (error) { task.reject(error); } // NEW
            active = null; void next(); // CHANGE
        }); // NEW
    } // NEW
    return { // NEW
        run(input) { // NEW
            if (stopping) return Promise.reject(Error('Field processing is stopping.')); // NEW
            if (queue.length >= maxQueue) return Promise.reject(Object.assign(Error('Field processing is busy. Work remains queued on its transport.'), { code: 'FIELD_BUSY' })); // NEW
            const captured = validateFieldJob(input); return new Promise((resolve, reject) => { queue.push({ input: captured, resolve, reject }); next(); }); // NEW
        }, // NEW
        stop({ deadline = Date.now() + 10000 } = {}) { stopping = true; for (const task of queue.splice(0)) task.reject(Error('Field processing stopped; retry the original operation.')); const done = new Promise(resolve => stopWaiters.push(resolve)); if (active) active.kill(); next(); return waitUntil(done, deadline, 'Field renderer'); }, // NEW
        status: () => ({ active: !!active, queued: queue.length, stopping }) // NEW
    }; // NEW
} // NEW
