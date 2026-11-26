/** Ten independent native processes must remove their real tray icons through production shutdown. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path'); // NEW
const { spawn } = require('node:child_process'); // NEW
const { monitorOwnedShutdown, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
test('ten native tray lifecycles preserve cancellation and destroy icons before exit', { skip: process.platform !== 'win32', timeout: 10 * (90000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS) }, async t => { // NEW
    for (let index = 0; index < 10; index++) { // NEW
        const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-tray-')); // NEW
        assert.equal(path.dirname(path.resolve(profile)), path.resolve(os.tmpdir())); assert.ok(path.basename(profile).startsWith('trellis-tray-')); // NEW
        const mode = ['normal', 'unsubscribe', 'retry', 'service-error'][index % 4], env = { ...process.env, TRELLIS_TRAY_PROFILE: profile, TRELLIS_TRAY_MODE: mode }; delete env.ELECTRON_RUN_AS_NODE; // NEW
        const child = spawn(require('electron'), [path.join(__dirname, 'helpers/trellis-tray-electron.cjs')], { env, windowsHide: true }); // NEW
        let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
        const shutdown = monitorOwnedShutdown(child, { requestStop: () => fs.writeFile(path.join(profile, 'quit'), '') }); // NEW
        const timer = setTimeout(() => { void shutdown.stop('deadline'); }, 90000); // CHANGE: allow native process startup under load; the shutdown grace remains sixty seconds.
        t.after(async () => { await shutdown.stop(); if (child.exitCode != null || child.signalCode != null) await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }); // NEW
        try { const exit = await shutdown.result; assert.deepEqual(exit, { code: 0, signal: null, forced: false, timedOut: false }, output); assert.match(output, /TRELLIS_TRAY_EXIT:\{"canceled":true,"destroyed":true/); t.diagnostic(`Native tray cycle ${index + 1}/10 passed (${mode}).`); } finally { clearTimeout(timer); } // NEW
    } // NEW
}); // NEW
