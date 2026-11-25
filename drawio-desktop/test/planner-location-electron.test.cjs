/** Isolate the native controls from the full application's startup and unrelated navigation checks. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { spawn } = require('node:child_process'); // NEW
test('native planner date-source controls retry and track planting edits while keeping captured cities', { timeout: 110000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/planner-location-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; process.stdout.write(data); }); child.stderr.on('data', data => { output += data; }); // NEW
    const timer = setTimeout(() => child.kill(), 100000); // NEW
    try { const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); }); assert.equal(code, 0, output); assert.match(output, /PLANNER_LOCATION_NATIVE passed/u); } finally { clearTimeout(timer); } // NEW
}); // NEW
