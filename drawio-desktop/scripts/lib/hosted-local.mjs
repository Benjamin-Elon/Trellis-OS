/** Campaign ownership, command evidence and acceptance rules shared by the host runner and its tests. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { spawn } from 'node:child_process'; // NEW
export const requiredStages = Object.freeze(['preflight', 'package', 'images', 'certificates', 'linux-suites', 'https', 'replication', 'takeover', 'remote-save', 'handback', 'isolation', 'restart', 'broker-restart', 'windows']); // NEW
export const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex'); // NEW
export const localDockerHost = 'npipe:////./pipe/dockerDesktopLinuxEngine'; // NEW
/** Never route a local campaign to a user's selected remote/cloud Docker context. */ // NEW
export function localDockerEnvironment(input) { const env = { ...input }; for (const name of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH', 'BUILDX_BUILDER', 'BUILDX_HOST', 'BUILDKIT_HOST', 'COMPOSE_BAKE']) delete env[name]; return env; } // NEW
/** All recursive campaign operations must resolve to one direct child of the dedicated artifact root. */ // NEW
export function campaignPath(root, id) { // NEW
    if (!/^run-[a-f0-9]{24}$/.test(id)) throw Error('Use a generated local qualification run ID.'); // NEW
    const base = path.resolve(root), target = path.resolve(base, id); if (path.dirname(target) !== base) throw Error('Campaign escaped its artifact root.'); return target; // NEW
} // NEW
export function tapCounts(output) { // NEW
    const counts = Object.fromEntries(['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].map(key => { const values = [...output.matchAll(new RegExp('^# ' + key + ' (\\d+)\\r?$', 'gm'))]; return [key, values.length ? Number(values.at(-1)[1]) : null]; })); // NEW
    if (!Number.isSafeInteger(counts.tests) || counts.tests < 1 || counts.pass !== counts.tests || ['fail', 'cancelled', 'skipped', 'todo'].some(key => counts[key] !== 0)) throw Error('Required suite is incomplete, failed, or skipped: ' + JSON.stringify(counts)); return counts; // NEW
} // NEW
/** Acceptance is never inferred from container health or a previous source revision. */ // NEW
export function accepted(report, currentSourceHash) { // NEW
    const countsPass = value => Number.isSafeInteger(value?.tests) && value.tests > 0 && value.pass === value.tests && ['fail', 'cancelled', 'skipped', 'todo'].every(key => value[key] === 0); // NEW
    return report.sourceHash === currentSourceHash && requiredStages.every(name => report.stages[name]?.status === 'passed') && report.cleanup?.status === 'passed' && countsPass(report.stages['linux-suites'].evidence) && countsPass(report.stages.https.evidence) && report.stages.windows.evidence?.cleanupConfirmed === true; // NEW
} // NEW
export async function writeJson(filename, value) { await fs.writeFile(filename, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 }); } // NEW
/** Commands use structured argument lists, no shell, and retain bounded stdout/stderr for diagnosis. */ // NEW
export async function command(executable, args, { cwd, env = process.env, input, log, timeout = 1800000, allowFailure = false } = {}) { // NEW
    const handle = log ? await fs.open(log, 'a', 0o600) : null; let writes = Promise.resolve(); // NEW
    try { // NEW
        return await new Promise((resolve, reject) => { // NEW
            const child = spawn(executable, args, { cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] }); let output = '', errorOutput = '', failure; // NEW
            const capture = (stream, error = false) => stream.on('data', chunk => { if (error) errorOutput = (errorOutput + chunk).slice(-8 * 1024 * 1024); else output = (output + chunk).slice(-8 * 1024 * 1024); if (handle) writes = writes.then(() => handle.write(chunk)).catch(error => { failure ||= error; }); }); // NEW
            capture(child.stdout); capture(child.stderr, true); child.on('error', error => { failure = error; }); child.stdin.on('error', error => { if (error.code !== 'EPIPE') failure ||= error; }); child.stdin.end(input); // NEW
            const timer = setTimeout(() => { failure = Error('Command exceeded its deadline: ' + executable); if (!child.pid) return; if (process.platform === 'win32') { const fallback = setTimeout(() => child.kill('SIGKILL'), 2000); fallback.unref(); const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); killer.on('error', () => child.kill('SIGKILL')); killer.once('exit', code => { if (code !== 0) child.kill('SIGKILL'); }); } else { try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') child.kill(); } } }, timeout); // NEW
            child.on('close', async code => { clearTimeout(timer); await writes; const result = { code, stdout: output, stderr: errorOutput }; if (failure || code !== 0 && !allowFailure) reject(Object.assign(failure || Error(executable + ' exited ' + code + ': ' + errorOutput.slice(-1800)), { result })); else resolve(result); }); // NEW
        }); // NEW
    } finally { await handle?.close(); } // NEW
} // NEW
export async function until(label, check, timeout = 180000, interval = 2000) { // NEW
    const deadline = Date.now() + timeout; let last; // NEW
    while (Date.now() < deadline) { try { const value = await check(); if (value) return value; } catch (error) { last = error; } await new Promise(resolve => setTimeout(resolve, interval)); } // NEW
    throw Error(label + ' timed out' + (last ? ': ' + last.message : '')); // NEW
} // NEW
