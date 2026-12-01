/** Exercise personal appearance against the shipped editor, including actual raster and print output. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs/promises'), os = require('node:os'); // NEW
const { runProductionFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
test('workspace appearance stays personal across live rendering, editing and output', { timeout: 130000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // CHANGE
    const result = await runProductionFixture(path.join(__dirname, 'helpers/workspace-appearance-electron.cjs'), {}, 130000); // CHANGE
    const diagnostic = [result.stdout, result.stderr].filter(Boolean).join('\n'), profile = result.stdout.match(/WORKSPACE_APPEARANCE_PROFILE: (.+)/)?.[1].trim(); // NEW
    if (profile && !result.forced && result.code != null) t.after(async () => { // NEW
        const resolved = path.resolve(profile); assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('trellis-appearance-')); // NEW
        await fs.rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // NEW
    }); // NEW
    assert.equal(result.forced || result.timedOut || !!result.signal, false, diagnostic); assert.equal(result.code, 0, diagnostic); // NEW
    assert.match(result.stdout, /WORKSPACE_APPEARANCE:passed/, diagnostic); // NEW
}); // NEW
