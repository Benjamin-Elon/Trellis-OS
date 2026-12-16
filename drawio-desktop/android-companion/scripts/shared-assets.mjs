import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Compare staging against the desktop source even when an older APK matches staging.
export async function verifySharedAssets(html, expected, webapp) {
    const required = new Set([...html.matchAll(/(?:src|href)=["'](shared\/[^"']+)["']/g)].map(match => match[1]));
    for (const [name, hash] of expected) {
        if (!name.startsWith('assets/public/shared/')) continue;
        const relative = name.slice('assets/public/'.length);
        const folder = relative.endsWith('.css') ? 'styles' : 'js';
        const source = path.join(webapp, folder, relative.slice('shared/'.length));
        if (hash !== createHash('sha256').update(await fs.readFile(source)).digest('hex'))
            throw Error('Stale shared source ' + relative);
        required.delete(relative);
    }
    if (required.size) throw Error('Missing shared web assets: ' + [...required].join(', '));
}
