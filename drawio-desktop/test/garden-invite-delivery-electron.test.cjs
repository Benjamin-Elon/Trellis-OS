const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW

/** Run one isolated invitation scenario in Chromium. */ // NEW
async function runFixture(args = []) { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/garden-share-focus-electron.cjs'), ...args], { env, timeout: 55000 }); // CHANGE
    assert.equal(result.error, undefined, result.stderr || result.stdout); // NEW
    assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    return result.stdout; // NEW
} // NEW

test('invitation previews fit docked and stacked layouts while sharing and delivery retain native focus', { timeout: 60000 + 100000 }, async () => { // CHANGE
    const stdout = await runFixture(); // CHANGE
    assert.match(stdout, /INVITE_DELIVERY:passed/); // CHANGE
    assert.match(stdout, /INVITE_PREVIEW:passed/); // CHANGE
}); // NEW

test('inline errors are red and advisories are amber in both Trellis themes', { timeout: 60000 + 100000 }, async () => { // NEW
    assert.match(await runFixture(['--warning-colors']), /WARNING_COLORS:passed/); // NEW
}); // NEW
