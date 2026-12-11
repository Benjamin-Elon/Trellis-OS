/** Read only the private pilot index; output contains public scope IDs, service identities and ports. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { pathToFileURL } from 'node:url'; // NEW
const { canonical, digest } = await import(pathToFileURL(path.resolve('src/main/trellis-share-protocol.js')).href); // NEW: this read-only fixture is injected over stdin, never installed in the runtime image.
const root = '/var/lib/trellis-hosted-pilot', manifest = JSON.parse(await fs.readFile(path.join(root, 'scopes.json'), 'utf8')), scopes = []; // NEW
for (const entry of manifest.entries.filter(item => item.activated && !item.deleted)) { // NEW
    const directory = path.join(root, 'scopes', digest(canonical(entry.scope))), filename = path.join(directory, 'trellis-sharing/canvases.json'); // NEW
    const registry = JSON.parse(await fs.readFile(filename, 'utf8').catch(error => { if (error.code === 'ENOENT' && entry.scope.kind === 'community') return '{"version":1,"entries":[]}'; throw error; })); // NEW
    if (entry.scope.kind === 'community' ? registry.entries.length !== 0 : registry.entries.length !== 1 || registry.entries[0].shareId !== entry.scope.id) throw Error('A hosted replica escaped its authorized scope.'); // NEW
    if (!entry.listenPort || !entry.hosting?.offer?.payload?.deviceId) throw Error('A hosted replica lacks its stable port or identity.'); // NEW
    scopes.push({ kind: entry.scope.kind, id: entry.scope.id, deviceId: entry.hosting.offer.payload.deviceId, port: entry.listenPort }); // NEW
} // NEW
if (!scopes.length || new Set(scopes.map(item => item.port)).size !== scopes.length || new Set(scopes.map(item => item.deviceId)).size !== scopes.length) throw Error('Hosted scope identities or ports overlap.'); // NEW
console.log(JSON.stringify({ scopes: scopes.sort((a, b) => a.id.localeCompare(b.id)), scopeIsolation: true })); // NEW
