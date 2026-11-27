/** Full application regression in a disposable profile; use the established production fixture and cleanup. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // NEW
const { PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
const { spawn } = require('node:child_process'); // NEW
for (const scenarios of ['normal', 'retry']) test('private projects ' + (scenarios === 'normal' ? 'initialize on cold and warm opening' : 'recover a failed creation without duplicates') + ' and retain history after reopening', { timeout: 140000 + PARENT_SHUTDOWN_MS + 3 * OUTER_MARGIN_MS }, async () => { // NEW
    const env = { ...process.env, TRELLIS_FIRST_OPEN_TEST: '1', TRELLIS_FIRST_OPEN_SCENARIOS: scenarios }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(process.execPath, [path.join(__dirname, '../scripts/run-production-smoke.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const deadline = setTimeout(() => child.kill(), 140000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS); // NEW: the existing production runner performs owned process-tree cleanup before this outer bound.
    try { const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); assert.equal(code, 0, output); assert.match(output, /FIRST_OPEN_PROJECT_RESULT:passed/); } finally { clearTimeout(deadline); } // NEW
}); // NEW
