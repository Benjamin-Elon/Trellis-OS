/** Exercise the shipped DevTools request exception in a real sandboxed renderer. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW

test('bundled DevTools opens and reopens without permitting document or network requests', { timeout: 65000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; // NEW
    delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/devtools-electron.cjs')], { env, timeout: 60000 }); // NEW
    const output = result.stdout + '\n' + result.stderr; // NEW
    assert.equal(result.error, undefined, output); // NEW
    assert.equal(result.status, 0, output); // NEW
    assert.match(result.stdout, /"devtools":true/, output); // NEW
}); // NEW
