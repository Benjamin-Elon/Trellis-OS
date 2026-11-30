/** Qualify live preferences against the real desktop, navigation guard and document lifecycle. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs/promises'), os = require('node:os'); // CHANGE
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
test('personal preferences apply live with no navigation and preserve pending/unsaved documents', { timeout: 190000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // CHANGE
    const helper = path.join(__dirname, 'helpers/preferences-live-production-electron.cjs'); require('node:child_process').execFileSync(process.execPath, ['--check', helper]); // NEW: fixture syntax errors must fail before a desktop process or identity is created.
    const result = await runProductionFixture(helper, {}, 190000); // NEW
    const diagnostic = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    const profile = result.stdout.match(/LIVE_PREFERENCES_PROFILE: (.+)/)?.[1].trim(); // NEW
    if (profile && /LIVE_PREFERENCES_CLEANUP: \{"ownedChildrenAlive":0\}/.test(result.stdout)) t.after(async () => { // NEW
        const resolved = path.resolve(profile); assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('trellis-preferences-live-')); // NEW
        await fs.rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // NEW: remove only this exited fixture's synthetic identity and profile.
    }); // NEW
    assert.equal(result.forced || result.timedOut || !!result.signal, false, diagnostic); assert.equal(result.code, 0, diagnostic); // NEW
    assert.match(result.stdout, /LIVE_PREFERENCES_PRODUCTION:passed/); assert.match(result.stdout, /LIVE_PREFERENCES_CLEANUP: \{"ownedChildrenAlive":0\}/); // NEW
}); // NEW
