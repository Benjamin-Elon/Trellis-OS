import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { verifySharedAssets } from '../scripts/shared-assets.mjs';

test('APK verification checks both the desktop license stylesheet and shared scripts for missing or stale inputs', async () => {
    const webapp = fileURLToPath(new URL('../../drawio/src/main/webapp/', import.meta.url));
    const html = '<link href="shared/trellis-license.css"><script src="shared/trellis-field-protocol.js"></script>';
    const css = 'assets/public/shared/trellis-license.css', js = 'assets/public/shared/trellis-field-protocol.js';
    const digest = async file => createHash('sha256').update(await fs.readFile(path.join(webapp, file))).digest('hex');
    const expected = new Map([[css, await digest('styles/trellis-license.css')], [js, await digest('js/trellis-field-protocol.js')]]);
    await verifySharedAssets(html, expected, webapp);
    for (const name of [css, js]) {
        const changed = new Map(expected);
        changed.delete(name);
        await assert.rejects(verifySharedAssets(html, changed, webapp), /Missing shared web assets/);
        changed.set(name, 'stale');
        await assert.rejects(verifySharedAssets(html, changed, webapp), /Stale shared source/);
    }
});
