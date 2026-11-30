const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const { spawn } = require('node:child_process'); // NEW
const path = require('node:path'); // NEW

test('Sync native controls preserve geometry, keyboard focus, theme contrast, and collaboration handoff', { timeout: 60000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/trellis-sync-status-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const deadline = setTimeout(() => child.kill(), 45000); // NEW: only this fixture's isolated process can be terminated.
    try { // NEW
        const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); // NEW
        assert.equal(code, 0, output); assert.match(output, /"ok":true/, output); // NEW
    } finally { clearTimeout(deadline); } // NEW
}); // NEW
