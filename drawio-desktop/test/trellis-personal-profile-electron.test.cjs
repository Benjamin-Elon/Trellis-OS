/** Native rendering remains isolated from installed accounts and project files. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { spawnSync } = require('node:child_process'); // NEW
test('absent profile photos render and export without warnings while valid masks and broken-image notices remain correct', { timeout: 90000 }, () => { // CHANGE
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/personal-profile-electron.cjs'), '--profile-images-only'], { env, windowsHide: true, encoding: 'utf8', timeout: 80000 }), diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // CHANGE
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /PROFILE_IMAGES:passed/); // CHANGE
}); // CHANGE
test('personal profiles and role cards render, crop, serialize and undo in Chromium', { timeout: 90000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/personal-profile-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 80000 }), diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /PERSONAL_PROFILE:passed/); // NEW
}); // NEW

test('required signup profile and settings share crop geometry in Chromium', { timeout: 90000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/identity-profile-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 80000 }), diagnostics = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    assert.equal(result.error, undefined, diagnostics); assert.equal(result.status, 0, diagnostics); assert.match(result.stdout, /IDENTITY_PROFILE_OK/); // NEW
}); // NEW
