/** Optional production smoke: three actual Electron processes share only a temporary profile. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs/promises'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { spawn } = require('node:child_process'); // NEW
const project = path.resolve(__dirname, '..'); // NEW
const { monitorOwnedShutdown, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
test('Home login survives process restart, canceled logout preserves drafts, and completed logout forgets access', { skip: process.env.TRELLIS_IDENTITY_LOGIN_ELECTRON_TEST !== '1', timeout: 3 * (185000 + PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS) + OUTER_MARGIN_MS }, async t => { // CHANGE
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-identity-login-electron-')); // NEW
    const runs = []; // NEW
    t.after(async () => { // NEW
        await Promise.allSettled(runs.map(run => run.shutdown.stop())); // NEW
        if (runs.some(run => run.child.pid != null && run.child.exitCode == null && run.child.signalCode == null)) throw new Error('Preserving login profile: an owned child has not exited.'); // NEW
        const resolved = path.resolve(profile); // NEW
        assert.equal(path.dirname(resolved), os.tmpdir()); assert.ok(path.basename(resolved).startsWith('trellis-identity-login-electron-')); // NEW: verify the absolute owned target before recursive cleanup.
        await fs.rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // NEW
    }); // NEW
    for (const phase of ['create', 'restore', 'logged-out']) { // NEW
        const env = { ...process.env, TRELLIS_LOGIN_TEST_PROFILE: profile, TRELLIS_LOGIN_TEST_PHASE: phase }; delete env.ELECTRON_RUN_AS_NODE; // NEW
        const stopFile = path.join(profile, phase + '.quit'); await fs.rm(stopFile, { force: true }); // NEW
        { // CHANGE: await native Electron closure before advancing or deleting its profile.
            const child = spawn(require('electron'), [path.join(__dirname, 'helpers/identity-login-production-electron.cjs')], { cwd: project, env, windowsHide: true }); // CHANGE
            const shutdown = monitorOwnedShutdown(child, { requestStop: () => fs.writeFile(stopFile, '') }); runs.push({ child, shutdown }); // NEW
            let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
            const timeout = setTimeout(() => { void shutdown.stop('deadline'); }, 185000); // CHANGE
            try { const exit = await shutdown.result; assert.equal(exit.forced || exit.timedOut || !!exit.signal || exit.code !== 0, false, output); assert.ok(require('node:fs').existsSync(path.join(project, '.test-artifacts', 'identity-login', path.basename(profile), phase + '.json')), output); } finally { clearTimeout(timeout); } // CHANGE
        } // CHANGE
    } // NEW
}); // NEW
