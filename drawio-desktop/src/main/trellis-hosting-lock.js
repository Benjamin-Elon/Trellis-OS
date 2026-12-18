import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { spawn } from 'node:child_process'; // NEW
import { readJson } from './trellis-input-policy.js';

/** flock locks the inherited open-file description; the main process retains that descriptor until shutdown. */ // NEW
async function linuxOwnership(root) { // NEW
    if (process.platform !== 'linux') return null; // NEW
    const descriptor = await fs.open(path.join(root, '.owner.flock'), 'a+', 0o600); // NEW
    try { // NEW
        await new Promise((resolve, reject) => { // NEW
            const child = spawn('flock', ['--nonblock', '--conflict-exit-code', '73', '3'], { stdio: ['ignore', 'ignore', 'pipe', descriptor.fd] }); let errorText = ''; // NEW
            const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Error('Linux ownership guard timed out.')); }, 10000); // NEW
            child.stderr.on('data', chunk => { errorText = (errorText + chunk).slice(-1000); }); child.once('error', error => { clearTimeout(timer); reject(error); }); // NEW
            child.once('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error(code === 73 ? 'Another hosted pilot owner is running.' : 'Linux flock ownership is unavailable: ' + errorText)); }); // NEW
        }); // NEW
    } catch (error) { await descriptor.close(); throw error; } // NEW
    return () => descriptor.close(); // NEW: closing the last descriptor releases the lock, including on abrupt process death.
} // NEW

/** A dead owner may be recovered; a live or unverifiable owner is never replaced. */ // NEW
export async function acquireHostingLock(root) { // NEW
    await fs.mkdir(root, { recursive: true, mode: 0o700 }); const lock = path.join(root, 'owner.lock'), token = crypto.randomUUID(); // NEW
    const releaseGuard = await linuxOwnership(root); // NEW
    async function claim() { // NEW
    try { const handle = await fs.open(lock, 'wx', 0o600); try { await handle.writeFile(JSON.stringify({ pid: process.pid, token, ...(releaseGuard ? { locking: 'linux-flock-v1' } : {}) })); await handle.sync(); } finally { await handle.close(); } } // CHANGE
    catch (error) { // NEW
        if (error.code !== 'EEXIST') throw error; const owner = await readJson(lock); // NEW
        if (!Number.isSafeInteger(owner.pid) || owner.pid < 1) throw new Error('Hosting lock requires operator review.'); // NEW
        let dead = !!releaseGuard && owner.locking === 'linux-flock-v1'; // NEW: owning flock proves every prior guarded owner has released, regardless of reused PIDs.
        try { if (!dead) process.kill(owner.pid, 0); } catch (probe) { // CHANGE
            if (probe.code !== 'ESRCH') throw probe; dead = true; // CHANGE
        } // NEW
        if (dead) { // NEW
            const recoveryFile = path.join(root, 'owner-recovery.lock'); if (releaseGuard && owner.locking === 'linux-flock-v1') await fs.rm(recoveryFile, { force: true }); const recovery = await fs.open(recoveryFile, 'wx', 0o600); // CHANGE: the kernel guard also excludes concurrent crash recovery.
            try { const current = await readJson(lock); if (current.token !== owner.token || current.pid !== owner.pid) throw new Error('Hosting owner changed during recovery. Retry startup.'); await fs.unlink(lock); return await claim(); } // CHANGE
            finally { await recovery.close(); await fs.unlink(recoveryFile); } // NEW
        } // NEW
        throw new Error('Another hosted pilot owner is running. Stop it before changing enrollment.'); // NEW
    } // NEW
    } // NEW
    try { await claim(); } catch (error) { await releaseGuard?.(); throw error; } // NEW
    return async () => { const owner = await readJson(lock).catch(() => null); if (owner?.token === token) await fs.unlink(lock); await releaseGuard?.(); }; // CHANGE
} // NEW
