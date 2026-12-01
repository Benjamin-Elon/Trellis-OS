/** Verify UI cleanup and Format/History against the shipped native editor in Chromium. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs/promises'), os = require('node:os'); // NEW
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
test('Shapes, promoted menu commands, and Format/History work in the real renderer without editing the document', { timeout: 70000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const helper = path.join(__dirname, 'helpers/ui-cleanup-renderer-electron.cjs'); // NEW
    const result = await runProductionFixture(helper, {}, 70000), diagnostic = [result.stdout, result.stderr].filter(Boolean).join('\n'); // NEW
    const profile = result.stdout.match(/UI_CLEANUP_PROFILE: (.+)/)?.[1].trim(); // NEW
    if (profile && !result.forced && result.code != null) t.after(async () => { // NEW
        const resolved = path.resolve(profile); assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('trellis-ui-cleanup-')); // NEW
        await fs.rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // NEW: validate the exact owned directory before recursive deletion.
    }); // NEW
    assert.equal(result.forced || result.timedOut || !!result.signal, false, diagnostic); assert.equal(result.code, 0, diagnostic); // NEW
    for (const marker of ['UI_CLEANUP_PRODUCTION:passed', 'RIGHT_SIDEBAR_PRODUCTION:passed', 'UI_CLEANUP_RENDERER:passed']) assert.ok(result.stdout.includes(marker), diagnostic); // NEW
}); // NEW
