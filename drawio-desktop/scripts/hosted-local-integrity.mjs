/** Verify every declared source byte before installing dependencies or accepting qualification evidence. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
export async function verifyPackage(root, { allowInstalledFiles = false } = {}) { // NEW
    root = path.resolve(root); // NEW
    const raw = await fs.readFile(path.join(root, 'source-manifest.json')), manifest = JSON.parse(raw); // NEW
    if (manifest.version !== 1 || !Array.isArray(manifest.files) || !manifest.files.length) throw Error('Invalid source manifest.'); // NEW
    const seen = new Set(); // NEW
    for (const file of manifest.files) { // NEW
        if (typeof file.path !== 'string' || file.path.includes('\\') || file.path.startsWith('/') || file.path.split('/').some(part => !part || part === '.' || part === '..') || seen.has(file.path) || !/^[a-f0-9]{64}$/.test(file.sha256)) throw Error('Unsafe or duplicate source manifest entry.'); // NEW
        seen.add(file.path); const target = path.resolve(root, file.path); // NEW
        const resolved = await fs.realpath(target), matches = process.platform === 'win32' ? resolved.toLowerCase() === target.toLowerCase() : resolved === target; // NEW
        if (!matches || !(await fs.lstat(target)).isFile() || crypto.createHash('sha256').update(await fs.readFile(target)).digest('hex') !== file.sha256) throw Error('Package integrity failed: ' + file.path); // NEW
    } // NEW
    if (!allowInstalledFiles) { // NEW
        const pending = ['']; while (pending.length) { const relative = pending.pop(); for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) { const name = path.join(relative, entry.name).replaceAll('\\', '/'); if (entry.isSymbolicLink()) throw Error('Unexpected package symlink: ' + name); if (entry.isDirectory()) pending.push(name); else if (name !== 'source-manifest.json' && !seen.has(name)) throw Error('Unexpected package input: ' + name); } } // NEW
    } // NEW
    return { sourceHash: crypto.createHash('sha256').update(raw).digest('hex'), files: manifest.files.length }; // NEW
} // NEW
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await verifyPackage(process.cwd()))); // NEW
