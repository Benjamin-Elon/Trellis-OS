import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

// The offline entry point declares every shared file. Resolve only flat Trellis assets.
function sharedSources(html, webapp) {
    const sources = new Map();
    for (const [, relative] of html.matchAll(/(?:src|href)\s*=\s*["'](shared\/[^"']+)["']/g)) {
        if (!/^shared\/trellis-[\w-]+\.(?:js|css)$/.test(relative) || sources.has(relative))
            throw Error('Invalid or duplicate shared asset ' + relative);
        const folder = relative.endsWith('.css') ? 'styles' : 'js';
        sources.set(relative, path.join(webapp, folder, path.basename(relative)));
    }
    return sources;
}

export async function stageSharedAssets(html, webapp, output) {
    const sources = sharedSources(html, webapp);
    await fs.mkdir(path.join(output, 'shared'), { recursive: true });
    for (const [relative, source] of sources) await fs.copyFile(source, path.join(output, relative));
}

// Compare staging against the desktop source even when an older APK matches staging.
export async function verifySharedAssets(html, expected, webapp) {
    const required = sharedSources(html, webapp);
    for (const [name, hash] of expected) {
        if (!name.startsWith('assets/public/shared/')) continue;
        const relative = name.slice('assets/public/'.length);
        const source = required.get(relative);
        if (!source) throw Error('Unexpected shared asset ' + relative);
        if (hash !== createHash('sha256').update(await fs.readFile(source)).digest('hex'))
            throw Error('Stale shared source ' + relative);
        required.delete(relative);
    }
    if (required.size) throw Error('Missing shared web assets: ' + [...required.keys()].join(', '));
}
