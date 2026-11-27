/** CSS visibility requires Chromium; this fixture never opens the user's profile or native picker. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawn } = require('node:child_process'); // NEW
test('creation image pickers stay visible across library views, routes and widths', { timeout: 150000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const child = spawn(require('electron'), [path.join(__dirname, 'helpers/creation-images-electron.cjs')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const deadline = setTimeout(() => child.kill(), 140000); // NEW
    try { // NEW
        const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); // NEW
        assert.equal(code, 0, output); assert.match(output, /CREATION_IMAGE_RENDER_OK/); // NEW
    } finally { clearTimeout(deadline); } // NEW
}); // NEW
