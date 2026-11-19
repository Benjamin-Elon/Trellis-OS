/** Exercise persistent library restoration, native layout and cached opening in isolated Chromium. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // NEW
const { spawn } = require('node:child_process'); // NEW
test('Chromium restores cached library rows and handles revocation before live listing finishes', { timeout: 85000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/garden-dialog-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const deadline = setTimeout(() => child.kill(), 75000); // NEW: the helper also owns a shorter deadline and an isolated app profile.
    try { const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); assert.equal(code, 0, output); assert.match(output, /LIBRARY_CACHE_RENDER_OK/); assert.match(output, /LIBRARY_STATUS_DOTS_OK/); } finally { clearTimeout(deadline); } // CHANGE
}); // NEW
