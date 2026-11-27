/** The bounded production runner owns a disposable identity, files and all child processes. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawn } = require('node:child_process'); // NEW
test('production library renders editable project photos and retains controls across cards, list and narrow windows', { timeout: 170000 }, async () => { // NEW
    const child = spawn(process.execPath, [path.join(__dirname, '../scripts/run-production-smoke.cjs')], { env: { ...process.env, TRELLIS_LIBRARY_LAYOUT_TEST: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); // NEW
    let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; }); // NEW
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }); assert.equal(code, 0, output); assert.match(output, /LIBRARY_LAYOUT_PRODUCTION_OK/); // NEW
}); // NEW
