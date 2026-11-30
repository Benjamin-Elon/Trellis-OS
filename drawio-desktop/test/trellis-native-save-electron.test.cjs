/** Real renderer save-gate recovery and durable native-file publication in an isolated profile. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'); // CHANGE
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('native backup failure retains dirty work, releases the save gate, and permits a durable retry', { timeout: 40000 + PARENT_SHUTDOWN_MS + OUTER_MARGIN_MS + 10000 }, async t => { // CHANGE
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-native-save-')); let confirmed = false; // CHANGE
    t.after(async () => { if (!confirmed) { console.error('Retained unconfirmed native-save profile:', profile); return; } assert.equal(path.dirname(profile), path.resolve(os.tmpdir())); assert.ok(path.basename(profile).startsWith('trellis-native-save-')); await fs.rm(profile, { recursive: true, force: true }); }); // CHANGE
    const result = await runProductionFixture(path.join(__dirname, 'helpers/native-save-robustness-electron.cjs'), { TRELLIS_NATIVE_SAVE_PROFILE: profile }, 40000); // CHANGE
    confirmed = result.forced === false && result.timedOut === false; const output = result.stdout + '\n' + result.stderr; // CHANGE
    assert.equal(result.timedOut, false, output); assert.equal(result.forced, false, output); assert.equal(result.code, 0, output); // CHANGE
    assert.match(output, /NATIVE_SAVE_ROBUSTNESS:\{"dirtyRetainedOnFailure":true,"saveGateReleased":true,"retrySaved":true\}/); // CHANGE
}); // CHANGE
