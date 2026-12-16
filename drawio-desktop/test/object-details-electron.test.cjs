/** Native Chromium editing and the actual desktop export renderer, isolated from the user's profile. */ // NEW
const assert = require('node:assert/strict'); // NEW
const path = require('node:path'); // NEW
const { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
const test = require('node:test'); // NEW
test('object details reuse the shipped toolbar and render complete rich text in desktop exports', { timeout: 125000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; if (env.TRELLIS_TEST_PROFILE === '1') env.TRELLIS_TEST_LAUNCH_AT = String(Date.now()); // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/object-details-electron.cjs')], { env, timeout: 120000 }); // NEW
    if (env.TRELLIS_TEST_PROFILE === '1') for (const line of String(result.stdout || '').split(/\r?\n/).filter(line => line.startsWith('ELECTRON_STARTUP_PROFILE:'))) console.log(line); // NEW: retain only phase metadata from a passing native child.
    assert.equal(result.error, undefined, result.stderr || result.stdout); // NEW
    assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /OBJECT_DETAILS_RESULT:/); // NEW
}); // NEW

test('extra-info dimensions survive manipulation with the real browser ResizeObserver', { timeout: 95000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; if (env.TRELLIS_TEST_PROFILE === '1') env.TRELLIS_TEST_LAUNCH_AT = String(Date.now()); // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/object-details-electron.cjs'), '--size-regression-only'], { env, timeout: 90000 }); // NEW
    if (env.TRELLIS_TEST_PROFILE === '1') for (const line of String(result.stdout || '').split(/\r?\n/).filter(line => line.startsWith('ELECTRON_STARTUP_PROFILE:'))) console.log(line); // NEW: retain only phase metadata from a passing native child.
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /EXTRA_INFO_SIZE_PRESERVED:/); assert.match(result.stdout, /OBJECT_DETAILS_SIZE_RESULT:passed/); // NEW
}); // NEW

test('object alerts use native pipe controls and SVG PNG PDF projections independently of native printing', { timeout: 125000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; if (env.TRELLIS_TEST_PROFILE === '1') env.TRELLIS_TEST_LAUNCH_AT = String(Date.now()); // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/object-details-electron.cjs'), '--projection-only'], { env, timeout: 120000 }); // CHANGE
    if (env.TRELLIS_TEST_PROFILE === '1') for (const line of String(result.stdout || '').split(/\r?\n/).filter(line => line.startsWith('ELECTRON_STARTUP_PROFILE:'))) console.log(line); // NEW: retain only phase metadata from a passing native child.
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // CHANGE
    assert.match(result.stdout, /OBJECT_DETAILS_RESULT:/); assert.match(result.stdout, /"pdfPages":null/); // CHANGE
}); // CHANGE
