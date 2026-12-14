/** Bound the production smoke from its parent without touching installed profiles or unrelated processes. */ // NEW
const fs = require('node:fs/promises'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { spawn } = require('node:child_process'); // CHANGE
const { monitorOwnedShutdown } = require('../test/helpers/electron-shutdown.cjs'); // NEW

async function run() { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-smoke-run-')); // NEW
    if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('trellis-smoke-run-')) throw new Error('Unexpected smoke control directory.'); // NEW: validate the exact recursive-cleanup target.
    const stopFile = path.join(directory, 'stop'); // NEW
    const env = { ...process.env, TRELLIS_SMOKE_STOP_FILE: stopFile }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const helper = process.env.TRELLIS_SPLASH_DIAGNOSTIC === '1' ? 'splash-diagnostic-electron.cjs' : 'garden-home-production-electron.cjs'; // CHANGE: reuse the bounded parent for focused splash diagnostics.
    const child = spawn(require('electron'), [path.join(__dirname, '../test/helpers', helper)], { env, windowsHide: true, stdio: 'inherit' }); // CHANGE
    const shutdown = monitorOwnedShutdown(child, { requestStop: () => fs.writeFile(stopFile, '') }); // NEW
    const timeout = setTimeout(() => { // CHANGE
        void shutdown.stop('deadline'); // NEW
    }, process.env.TRELLIS_PHYSICAL_ANDROID_TEST === '1' ? 1830000 : process.env.TRELLIS_TEST_DEBUG === '1' ? 330000 : process.env.TRELLIS_MEMBERSHIP_QUALIFICATION === '1' ? 400000 : process.env.TRELLIS_COMMUNITY_CREATION_TEST === '1' || process.env.TRELLIS_FIRST_SAVE_TEST === '1' || process.env.TRELLIS_GEOGRAPHIC_TEST === '1' ? 280000 : process.env.TRELLIS_GARDEN_PROJECTS_TEST === '1' || process.env.TRELLIS_QUICKSTART_SMOKE === '1' ? 220000 : 140000); // CHANGE: first-save coverage includes recovery plus fresh private and shared entry flows.
    try { // NEW
        const result = await shutdown.result; process.exitCode = result.forced || result.timedOut || result.signal ? 1 : result.code ?? 1; // CHANGE
    } finally { clearTimeout(timeout); if (child.pid == null || child.exitCode != null || child.signalCode != null) await fs.rm(directory, { recursive: true, force: true }); } // CHANGE: preserve controls if child termination was not confirmed.
} // NEW
run().catch(error => { console.error(error); process.exitCode = 1; }); // NEW
