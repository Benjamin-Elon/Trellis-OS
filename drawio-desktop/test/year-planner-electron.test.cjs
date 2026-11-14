/** Native focus and timing checks use an isolated profile and deterministic editing claims. */ // CHANGE
const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const path = require('node:path'); // CHANGE
const { spawn } = require('node:child_process'); // CHANGE

test('Year Plan navigation and Save work in local and managed native windows', { timeout: 90000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/year-planner-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // CHANGE
    let output = ''; // CHANGE
    child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // CHANGE
    const timer = setTimeout(() => child.kill(), 80000); // CHANGE
    try { // CHANGE
        const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); }); // CHANGE
        assert.equal(code, 0, output); assert.match(output, /YEAR_PLAN_NATIVE:local passed/); assert.match(output, /YEAR_PLAN_NATIVE:managed passed/); // CHANGE
    } finally { clearTimeout(timer); } // CHANGE
}); // CHANGE
