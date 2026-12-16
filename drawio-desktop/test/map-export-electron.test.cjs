/** Production export renderer in a disposable profile; no live user documents. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // NEW
const { runProductionFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('native SVG, PNG and PDF show map strokes and embed canonical authored XML', { timeout: 200000 }, async () => { // NEW
    const result = await runProductionFixture(path.join(__dirname, 'helpers/map-export-electron.cjs'), {}, 100000); // NEW
    assert.equal(result.code, 0, result.stderr || result.stdout); assert.equal(result.forced, false); assert.equal(result.timedOut, false); // NEW
    assert.match(result.stdout, /MAP_EXPORT_RESULT:/); // NEW
}); // NEW
