/** Hidden Chromium focus ownership across native graph disposal. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // NEW
const { runProductionFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('Equipment releases native focus containment on owner destruction', { timeout: 125000 }, async () => { // NEW
    const result = await runProductionFixture(path.join(__dirname, 'helpers/equipment-disposal-electron.cjs'), {}, 30000); // NEW
    assert.equal(result.code, 0, result.stderr || result.stdout); assert.equal(result.forced, false); assert.equal(result.timedOut, false); // NEW
    assert.match(result.stdout, /EQUIPMENT_DISPOSAL_RESULT:/); // NEW
}); // NEW
