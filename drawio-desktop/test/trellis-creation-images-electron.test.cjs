/** CSS visibility requires Chromium; this fixture never opens the user's profile or native picker. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('creation image pickers stay visible across library views, routes and widths', { timeout: 150000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const { code, stdout, stderr } = await runElectronFixture([path.join(__dirname, 'helpers/creation-images-electron.cjs')], { env, timeout: 140000 });
    const output = stdout + stderr;
    assert.equal(code, 0, output); assert.match(output, /CREATION_IMAGE_RENDER_OK/); // NEW // NEW
}); // NEW
