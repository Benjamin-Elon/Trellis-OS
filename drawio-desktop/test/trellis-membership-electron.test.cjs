/** Run the production graph, command context and membership guard in a test-owned renderer. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawn } = require('node:child_process'); // CHANGE
test('native membership review, clipboard restrictions, uniqueness and history are atomic', { timeout: 90000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/trellis-membership-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // CHANGE
    let output = ''; child.stdout.on('data', value => { output += value; }); child.stderr.on('data', value => { output += value; }); // CHANGE
    const timer = setTimeout(() => child.kill(), 80000); // CHANGE
    try { const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); assert.equal(code, 0, output); assert.match(output, /membership safeguards passed/); } finally { clearTimeout(timer); } // CHANGE
}); // CHANGE
