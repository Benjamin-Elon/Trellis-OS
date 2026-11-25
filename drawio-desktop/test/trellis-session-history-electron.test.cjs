/** Exercise native editor actions and keyboard dispatch in an isolated Chromium window. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawn } = require('node:child_process'); // NEW
test('native history actions and shortcuts share the checked session manager', { timeout: 60000 }, async () => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/session-history-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const deadline = setTimeout(() => child.kill(), 50000); // NEW
    try { const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); assert.equal(code, 0, output); assert.match(output, /Session history Chromium checks passed/); } finally { clearTimeout(deadline); } // NEW
});
