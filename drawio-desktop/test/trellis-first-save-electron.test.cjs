/** The production fixture owns its profile and transports; its parent bounds native shutdown. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process'); // NEW
const { PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
test('initial save shows native loading feedback, restores Settings on failure and records private/shared timings', { timeout: 280000 + PARENT_SHUTDOWN_MS + 3 * OUTER_MARGIN_MS }, async () => { // NEW
    const env = { ...process.env, TRELLIS_FIRST_SAVE_TEST: '1', TRELLIS_CREATION_DIAGNOSTICS: '1' }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(process.execPath, [path.join(__dirname, '../scripts/run-production-smoke.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const deadline = setTimeout(() => child.kill(), 280000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS); // NEW
    try { // NEW
        const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); // NEW
        const directory = path.join(__dirname, '../.test-artifacts/first-save'); fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(path.join(directory, 'native.log'), output); // NEW
        const timings = output.split(/\r?\n/).filter(line => line.startsWith('GARDEN_SAVE_TIMING: ')).map(line => JSON.parse(line.slice('GARDEN_SAVE_TIMING: '.length))); // NEW
        fs.writeFileSync(path.join(directory, 'backend-timings.json'), JSON.stringify(timings, null, 2)); // NEW
        assert.equal(code, 0, output); assert.match(output, /FIRST_SAVE_RESULT:passed/); // NEW
    } finally { clearTimeout(deadline); } // NEW
}); // NEW
