import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { stageSharedAssets, verifySharedAssets } from '../scripts/shared-assets.mjs';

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

test('the phone stages exactly the shared scripts and styles declared by its entry point', async t => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const webapp = path.join(root, '../drawio/src/main/webapp');
    const html = await fs.readFile(path.join(root, 'www/index.html'), 'utf8');
    const output = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-field-web-'));
    t.after(() => fs.rm(output, { recursive: true, force: true }));
    await stageSharedAssets(html, webapp, output);
    const files = new Map();
    for (const name of await fs.readdir(path.join(output, 'shared'))) {
        const data = await fs.readFile(path.join(output, 'shared', name));
        files.set('assets/public/shared/' + name, createHash('sha256').update(data).digest('hex'));
    }
    for (const file of ['trellis-license.css', 'trellis-permission-core.js', 'trellis-field-protocol.js', 'trellis-field-delivery.js'])
        assert.ok(files.has('assets/public/shared/' + file), file);
    await verifySharedAssets(html, files, webapp);
    await assert.rejects(stageSharedAssets('<script src="shared/../invalid.js">', webapp, output), /Invalid/);
    await assert.rejects(stageSharedAssets(html + html, webapp, output), /duplicate/);
});
