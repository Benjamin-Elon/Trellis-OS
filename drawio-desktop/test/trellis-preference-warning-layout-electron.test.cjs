/** Verify actual CSS geometry and keyboard recovery independently of production account startup. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), os = require('node:os'), fs = require('node:fs/promises'); // CHANGE
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // CHANGE
test('preference banners fit both layouts and themes and recover through native keyboard controls', { timeout: 100000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // CHANGE
    const helper = path.join(__dirname, 'helpers/preference-warning-layout-electron.cjs'); require('node:child_process').execFileSync(process.execPath, ['--check', helper]); // CHANGE
    const result = await runProductionFixture(helper, {}, 100000), diagnostic = [result.stdout, result.stderr].filter(Boolean).join('\n'); // CHANGE
    const profile = result.stdout.match(/PREFERENCE_LAYOUT_PROFILE: (.+)/)?.[1].trim(); // CHANGE
    if (profile && !result.forced && !result.signal) t.after(async () => { const resolved = path.resolve(profile); assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('trellis-preference-layout-')); await fs.rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }); // CHANGE
    assert.equal(result.code, 0, diagnostic); assert.equal(result.forced || result.timedOut || !!result.signal, false, diagnostic); assert.match(result.stdout, /PREFERENCE_WARNING_LAYOUT:passed/); // CHANGE
}); // CHANGE
