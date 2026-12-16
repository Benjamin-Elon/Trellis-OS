/** Native minimization must not be replaced with hidden-window or unthrottled test emulation. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), os = require('node:os'), fs = require('node:fs/promises'); // NEW
const { launchElectronFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
test('production loading completes before restoring a natively minimized window', { timeout: 60000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-loading-')), env = { ...process.env, TRELLIS_LOADING_PROFILE: profile }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const shutdown = launchElectronFixture([path.join(__dirname, 'helpers/loading-minimized-electron.cjs')], { env }), { child } = shutdown; // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const timer = setTimeout(() => shutdown.stop('deadline'), 60000); // NEW
    try { const result = await shutdown.result; assert.deepEqual(result.exit, { code: 0, signal: null, forced: false, timedOut: false }, output); assert.match(output, /TRELLIS_LOADING_NATIVE_OK:/); t.diagnostic(output.match(/TRELLIS_LOADING_NATIVE_OK:[^\r\n]+/)[0]); } // NEW
    finally { clearTimeout(timer); if (child.exitCode != null) await fs.rm(profile, { recursive: true, force: true }); } // NEW
}); // NEW
