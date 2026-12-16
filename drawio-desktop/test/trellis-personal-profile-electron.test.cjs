/** Native rendering remains isolated from installed accounts and project files. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { runElectronFixture } = require('./helpers/electron-shutdown.cjs'); // NEW
test('absent profile photos render and export without warnings while valid masks and broken-image notices remain correct', { timeout: 90000 + 100000 }, async () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = await runElectronFixture([path.join(__dirname, 'helpers/personal-profile-electron.cjs'), '--profile-images-only'], { env, timeout: 80000 }), diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // CHANGE
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /PROFILE_IMAGES:passed/); // CHANGE
}); // CHANGE
test('personal profiles and role cards render, crop, serialize and undo in Chromium', { timeout: 90000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/personal-profile-electron.cjs')], { env, timeout: 80000 }), diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /PERSONAL_PROFILE:passed/); // NEW
}); // NEW

test('required signup profile and settings share crop geometry in Chromium', { timeout: 90000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/identity-profile-electron.cjs')], { env, timeout: 80000 }), diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /IDENTITY_PROFILE_OK/); // NEW
}); // NEW
