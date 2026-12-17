/** Exercise production equipment and task controls in real hidden Chromium. */ // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW

test('owner approves an 18-tool wishlist from the unsaved changes prompt', { timeout: 225000 }, async () => {
    const env = { ...process.env, TRELLIS_EQUIPMENT_APPROVAL: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await runElectronFixture([path.join(__dirname, 'helpers/garden-equipment-electron.cjs')], { env, timeout: 120000 });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /APPROVAL_RESULT:/);
});

test('equipment planning renders compactly and keyboard tool selection persists in the real task overlay', { timeout: 125000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/garden-equipment-electron.cjs')], { env, timeout: 120000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); // NEW
    assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /EQUIPMENT_RESULT:/); // NEW
}); // NEW
