#!/usr/bin/env node
/** Build a Linux service directory from an explicit public-source allowlist, excluding desktop profiles. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), output = path.resolve(process.argv[2] || path.join(source, '.test-artifacts', 'hosted-pilot-package')); // NEW
if (output === source || source.startsWith(output + path.sep) || output === path.parse(output).root) throw new Error('Choose a separate absent package directory.'); // NEW
await fs.mkdir(output, { recursive: false }); // NEW
const inputs = ['src/main', 'drawio/src/main/webapp', 'scripts/package-hosted-pilot.mjs', 'scripts/hosted-pilot.mjs', 'scripts/exchange-broker.mjs', 'scripts/invitation-mail.mjs', 'deploy/trellis-invitation-mail.service', 'deploy/trellis-invitation-mail.nginx.conf', 'docs/invitation-mail.md', 'scripts/hosted-container.mjs', 'scripts/hosted-local-health.mjs', 'scripts/hosted-local-integrity.mjs', 'deploy/trellis-hosted-pilot.service', 'deploy/trellis-exchange-broker.service', 'deploy/Dockerfile.hosted', 'docs/hosted-coordination.md', 'docs/automatic-setup-and-field-sync.md', 'package.json', 'package-lock.json', 'LICENSE', 'LICENSES.md', 'PERMISSIONS.md', 'SERVICES.md', 'drawio/LICENSE', 'vendor/syncthing/linux-x64', 'vendor/syncthing/linux-arm64']; // CHANGE: ship container supervision and private liveness checks, never the qualification harness.
inputs.push('deploy/trellis-api.nginx.conf');
for (const input of inputs) { const target = path.join(output, input); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.cp(path.join(source, input), target, { recursive: true, errorOnExist: true, force: false, filter: filename => !filename.split(path.sep).includes('WEB-INF') }); } // NEW
const files = []; const pending = [output]; // NEW
while (pending.length) { const directory = pending.pop(); for (const item of await fs.readdir(directory, { withFileTypes: true })) { const filename = path.join(directory, item.name); if (item.isDirectory()) pending.push(filename); else if (!item.isSymbolicLink()) files.push({ path: path.relative(output, filename).replaceAll('\\', '/'), sha256: crypto.createHash('sha256').update(await fs.readFile(filename)).digest('hex') }); else throw new Error('Service packages cannot contain symbolic links.'); } } // NEW
files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0); await fs.writeFile(path.join(output, 'source-manifest.json'), JSON.stringify({ version: 1, files }, null, 2), { flag: 'wx' }); console.log(output); // NEW
