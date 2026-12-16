/** Chromium verifies workspace transitions, keyboard activation, focus, and narrow toolbar layout. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('contextual dashboard works at desktop and narrow widths without losing keyboard focus', { timeout: 90000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/contextual-controls-electron.cjs')], { env, timeout: 85000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /CONTEXTUAL_CONTROLS_RESULT/, result.stderr); // CHANGE
}); // CHANGE
