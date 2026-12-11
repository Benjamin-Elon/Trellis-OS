/** Own the virtual display directly: the service finishes its handoff before display shutdown or container exit. */ // NEW
import { spawn, execFile } from 'node:child_process'; // NEW
import { promisify } from 'node:util'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
const execute = promisify(execFile); let service, display, signal, finishing = false, displayLost = false; // NEW
function stop(value) { signal ||= value; service?.kill(value); } // NEW
process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT')); // NEW
const closed = child => new Promise(resolve => { child.once('error', error => resolve({ error })); child.once('close', (code, ended) => resolve({ code, signal: ended })); }); // NEW
async function stopDisplay(done) { // NEW
    if (display.exitCode !== null || display.signalCode !== null) return done; // NEW
    display.kill('SIGTERM'); const timer = setTimeout(() => display.kill('SIGKILL'), 5000); try { return await done; } finally { clearTimeout(timer); } // NEW
} // NEW
async function main() { // NEW
    if (process.platform !== 'linux') throw Error('The hosted container supervisor requires Linux.'); // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-display-')), authority = path.join(directory, 'authority'), cookie = crypto.randomBytes(16).toString('hex'); let displayClosed; // NEW
    try { // NEW
        await fs.writeFile(authority, '', { mode: 0o600 }); await execute('xauth', ['-f', authority, 'add', ':0', '.', cookie]); // NEW
        display = spawn('Xvfb', ['-displayfd', '3', '-nolisten', 'tcp', '-screen', '0', '1280x900x24', '-auth', authority], { stdio: ['ignore', 'ignore', 'inherit', 'pipe'] }); displayClosed = closed(display); // NEW
        const number = await new Promise((resolve, reject) => { // NEW
            let text = ''; const timer = setTimeout(() => reject(Error('Xvfb readiness timed out.')), 15000); // NEW
            display.stdio[3].on('data', chunk => { text += chunk; if (text.includes('\n')) { clearTimeout(timer); const value = text.trim(); /^\d{1,5}$/.test(value) ? resolve(value) : reject(Error('Invalid Xvfb display number.')); } }); // NEW
            display.once('error', error => { clearTimeout(timer); reject(error); }); display.once('close', () => { clearTimeout(timer); reject(Error('Xvfb exited before readiness.')); }); // NEW
        }); // NEW
        // X.Org loads protocol/cookie data from the auth file independently of its client display selector (os/auth.c, LoadAuthorization). // NEW
        await execute('xauth', ['-f', authority, 'add', ':' + number, '.', cookie]); // NEW
        if (signal) { process.exitCode = 0; return; } // NEW
        display.once('close', () => { if (!finishing) { displayLost = true; service?.kill('SIGTERM'); } }); // NEW
        service = spawn(process.execPath, process.argv.slice(2), { env: { ...process.env, DISPLAY: ':' + number, XAUTHORITY: authority }, detached: true, stdio: 'inherit' }); // NEW
        const result = await closed(service); finishing = true; // NEW
        if (service.pid) { try { process.kill(-service.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } } // NEW: reap any owned daemon left after an unexpected service exit.
        if (result.error) throw result.error; process.exitCode = displayLost ? 1 : result.code ?? (result.signal === signal ? 0 : 1); // NEW
    } finally { // NEW
        finishing = true; if (displayClosed) await stopDisplay(displayClosed); // NEW
        if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir())) throw Error('Invalid private display cleanup target.'); await fs.rm(directory, { recursive: true, force: true }); // NEW
    } // NEW
} // NEW
await main().catch(error => { console.error(String(error.message).replace(/[a-f0-9]{32}/gi, '[redacted]')); process.exitCode = 1; }); // NEW: xauth failures must not print the private display cookie.
