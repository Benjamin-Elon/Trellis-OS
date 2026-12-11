/** Stream bounded proof objects and all retained origin namespaces; installation is atomic after domain verification. */ // CHANGE
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { canonical } from './trellis-share-protocol.js'; // NEW
import { parseJson } from './trellis-input-policy.js'; // CHANGE
import { createProofStore, proofScope, validateProofRef, proofBudget, proofError } from './trellis-proof-store.js'; // NEW
import { createProofRepository } from './trellis-proof-repository.js'; // NEW

const namespaces = ['record', 'history', 'index', 'image', 'manifest'], format = 'trellis-proof-backup', maximumFrame = 512 * 1024, chunkSize = 256 * 1024; // CHANGE
const frame = value => Buffer.from(canonical(value) + '\n'); // NEW
const same = (a, b) => canonical(a) === canonical(b); // NEW

/** Witness indexes deliberately omit unrelated siblings. Domain verifyRoots must validate complete directory roots and selected witness paths. */ // CHANGE
async function checkEdges(store, ref, resolve) { // CHANGE
    if (ref.kind === 'record' || ref.kind === 'history') { // NEW
        const record = await store.readRecord(ref); // NEW
        for (const dependency of record.dependencies) { const origin = resolve(dependency.scope), actual = await origin.describe(dependency.kind, dependency.hash); if (!same(actual, dependency)) throw proofError('PROOF_HASH', 'A retained dependency has different metadata.'); await origin.readBytes(actual); } // CHANGE
    } else if (ref.kind === 'index') { // NEW
        const node = await store.read(ref), entries = node?.kind === 'bucket' ? node.entries : node?.kind === 'branch' ? node.children : null; // NEW
        if (node?.version !== 1 || !Array.isArray(entries) || entries.length > 32 || entries.some(row => !Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' || !/^[a-f0-9]{64}$/.test(row[1]))) throw proofError('INVALID_PROOF', 'Invalid retained directory index.'); // CHANGE
    } // NEW
} // NEW
async function* addresses(store) { // NEW
    for (const kind of namespaces) { // NEW
        let entries; try { entries = await fs.opendir(path.join(store.directory, kind)); } catch (error) { if (error.code === 'ENOENT') continue; throw error; } // NEW
        for await (const entry of entries) { const match = /^([a-f0-9]{64})\.(json|bin)$/.exec(entry.name); if (!entry.isFile() || !match || match[2] !== (kind === 'image' ? 'bin' : 'json')) throw Object.assign(proofError('INVALID_PROOF', 'Unexpected retained proof storage content.'), { namespace: kind, entry: entry.name }); yield await store.describe(kind, match[1]); } // NEW
    } // NEW
} // NEW
/** Export is an explicit owner operation. Namespace enumeration never crosses into sibling projects. */ // NEW
async function* retainedStores(repository) { // NEW
    for (const kind of ['project', 'community']) { // NEW
        let entries; try { entries = await fs.opendir(path.join(repository.directory, kind)); } catch (error) { if (error.code === 'ENOENT') continue; throw error; } // NEW
        for await (const entry of entries) { // NEW
            if (!entry.isDirectory() || entry.isSymbolicLink()) throw proofError('INVALID_PROOF', 'Invalid retained origin namespace.'); const scope = proofScope({ kind, id: entry.name }); // NEW
            yield createProofStore({ directory: path.join(repository.directory, kind, entry.name), scope, allowForeignDependencies: true }); // NEW
        } // NEW
    } // NEW
} // NEW
function resolver(directory, scope, storage) { // NEW
    const cache = new Map(); return origin => { // NEW
        const pinned = proofScope(origin); if (storage === 'store' && !same(pinned, scope)) throw proofError('PROOF_SCOPE', 'A single-origin package cannot import another scope.'); // NEW
        const key = canonical(pinned); if (!cache.has(key)) cache.set(key, createProofStore({ directory: storage === 'repository' ? path.join(directory, pinned.kind, pinned.id) : directory, scope: pinned, allowForeignDependencies: storage === 'repository' })); return cache.get(key); // NEW
    }; // NEW
} // NEW
/** A missing dependency, invalid signature or missing footer prevents a complete package. Stream backpressure bounds aggregate memory. */ // CHANGE
export async function* exportProofBackup({ store, repository, roots, verifyRoots, signal }) { // CHANGE
    const owner = repository || store, scope = proofScope(owner?.scope), storage = repository ? 'repository' : 'store'; // NEW
    if (typeof verifyRoots !== 'function' || !Array.isArray(roots) || !roots.length || roots.length > 100) throw proofError('INVALID_PROOF', 'A backup requires verified signed roots.'); // NEW
    for (const root of roots) validateProofRef(root, scope); await verifyRoots(roots, owner); // NEW
    const checksum = crypto.createHash('sha256'), resolve = resolver(owner.directory, scope, storage); let count = 0; // CHANGE
    const header = frame({ format, version: 2, storage, scope, roots }); checksum.update(header); yield header; // CHANGE
    const stores = repository ? retainedStores(repository) : [store]; // NEW
    for await (const origin of stores) for await (const ref of addresses(origin)) { // NEW
        await checkEdges(origin, ref, resolve); const bytes = await origin.readBytes(ref, proofBudget({ signal })); // CHANGE
        const start = frame({ kind: 'object', ref }); checksum.update(start); yield start; // NEW
        for (let offset = 0; offset < bytes.length; offset += chunkSize) { if (signal?.aborted) throw proofError('ABORT_ERR', 'Proof export was canceled.'); const chunk = frame({ kind: 'chunk', offset, base64: bytes.subarray(offset, offset + chunkSize).toString('base64') }); checksum.update(chunk); yield chunk; } // NEW
        const end = frame({ kind: 'end', hash: ref.hash }); checksum.update(end); yield end; count++; // NEW
    } // NEW
    await verifyRoots(roots, owner); yield frame({ kind: 'complete', count, hash: checksum.digest('hex') }); // NEW
} // NEW
async function* frames(input, signal) { // NEW
    let pending = [], pendingBytes = 0; // NEW
    for await (const chunk of input) { // NEW
        if (signal?.aborted) throw proofError('ABORT_ERR', 'Proof restore was canceled.'); const bytes = Buffer.from(chunk); let offset = 0; // NEW
        while (offset < bytes.length) { // NEW
            const newline = bytes.indexOf(10, offset), end = newline < 0 ? bytes.length : newline; if (pendingBytes + end - offset > maximumFrame) throw proofError('INPUT_LIMIT', 'Backup frame exceeds its byte limit.'); // NEW
            pending.push(bytes.subarray(offset, end)); pendingBytes += end - offset; if (newline < 0) break; yield Buffer.concat(pending, pendingBytes); pending = []; pendingBytes = 0; offset = newline + 1; // NEW
        } // NEW
    } if (pendingBytes) throw proofError('PROOF_INCOMPLETE', 'Proof backup ended in an incomplete frame.'); // NEW
} // NEW
/** No package-supplied paths are accepted. Content stays in a newly allocated staging directory until every check passes. */ // CHANGE
export async function restoreProofBackup({ input, destination, scope, verifyRoots, signal }) { // NEW
    const pinned = proofScope(scope), target = path.resolve(destination), parent = path.dirname(target); // NEW
    if (typeof verifyRoots !== 'function' || parent === target) throw proofError('INVALID_PROOF', 'Restore requires signed-root verification and a new destination.'); // NEW
    const absent = async () => { try { await fs.lstat(target); throw proofError('PROOF_DESTINATION_EXISTS', 'Restore destination already exists.'); } catch (error) { if (error.code !== 'ENOENT') throw error; } }; // NEW
    await absent(); await fs.mkdir(parent, { recursive: true }); const staging = await fs.mkdtemp(path.join(parent, '.trellis-proof-restore-')), checksum = crypto.createHash('sha256'); // CHANGE
    let header, resolve, owner, active, completed = false, count = 0, installed = false; // CHANGE
    try { // NEW
        for await (const raw of frames(input, signal)) { // NEW
            if (completed) throw proofError('INVALID_PROOF', 'Backup contains data after its completion marker.'); const value = parseJson(raw.toString('utf8'), maximumFrame); if (canonical(value) !== raw.toString('utf8')) throw proofError('INVALID_PROOF', 'Backup frames must be canonical.'); // NEW
            if (!header) { // NEW
                if (value.format !== format || value.version !== 2 || !['store', 'repository'].includes(value.storage) || !same(proofScope(value.scope), pinned) || !Array.isArray(value.roots) || !value.roots.length || value.roots.length > 100 || Object.keys(value).some(key => !['format', 'version', 'storage', 'scope', 'roots'].includes(key))) throw proofError('INVALID_PROOF', 'Unsupported proof backup header.'); // CHANGE
                for (const root of value.roots) validateProofRef(root, pinned); header = value; resolve = resolver(staging, pinned, value.storage); owner = value.storage === 'repository' ? createProofRepository({ directory: staging, scope: pinned, authorizeOrigin: async () => true }) : resolve(pinned); // NEW: this read-only staging resolver authenticates bytes; the mandatory domain callback must validate signed roots and original source closure.
            } else if (value.kind === 'object') { // NEW
                if (active || Object.keys(value).some(key => !['kind', 'ref'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid backup object boundary.'); validateProofRef(value.ref, value.ref?.scope); const origin = resolve(value.ref.scope), filename = origin.location(value.ref); // NEW
                await fs.mkdir(path.dirname(filename), { recursive: true }); active = { ref: value.ref, origin, handle: await fs.open(filename, 'wx'), bytes: 0, hash: crypto.createHash('sha256') }; // NEW: duplicate addresses cannot overwrite staged bytes.
            } else if (value.kind === 'chunk') { // NEW
                if (!active || value.offset !== active.bytes || typeof value.base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value.base64) || Object.keys(value).some(key => !['kind', 'offset', 'base64'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid backup content chunk.'); // NEW
                const bytes = Buffer.from(value.base64, 'base64'); if (!bytes.length || bytes.length > chunkSize || bytes.toString('base64') !== value.base64 || active.bytes + bytes.length > active.ref.bytes) throw proofError('PROOF_HASH', 'Backup content exceeds its bounded reference.'); // NEW
                await active.handle.writeFile(bytes); active.hash.update(bytes); active.bytes += bytes.length; // NEW
            } else if (value.kind === 'end') { // NEW
                if (!active || value.hash !== active.ref.hash || active.bytes !== active.ref.bytes || active.hash.digest('hex') !== active.ref.hash || Object.keys(value).some(key => !['kind', 'hash'].includes(key))) throw proofError('PROOF_HASH', 'Backup content differs from its address.'); // NEW
                await active.handle.sync(); await active.handle.close(); active.handle = null; if (active.ref.kind === 'image') await active.origin.readImage(active.ref); else if (['record', 'history'].includes(active.ref.kind)) await active.origin.readRecord(active.ref); else await active.origin.read(active.ref); active = null; count++; // NEW
            } else if (value.kind === 'complete') { // NEW
                if (active || value.count !== count || value.hash !== checksum.digest('hex') || Object.keys(value).some(key => !['kind', 'count', 'hash'].includes(key))) throw proofError('PROOF_INCOMPLETE', 'Proof backup completion check failed.'); completed = true; continue; // CHANGE
            } else throw proofError('INVALID_PROOF', 'Invalid proof backup frame.'); // NEW
            checksum.update(raw); checksum.update('\n'); // NEW
        } // NEW
        if (!completed) throw proofError('PROOF_INCOMPLETE', 'Proof backup is missing its completion marker.'); // NEW
        const stores = header.storage === 'repository' ? retainedStores(owner) : [owner]; for await (const origin of stores) for await (const ref of addresses(origin)) await checkEdges(origin, ref, resolve); // NEW
        for (const root of header.roots) await owner.readBytes(root, proofBudget({ signal })); await verifyRoots(header.roots, owner); if (signal?.aborted) throw proofError('ABORT_ERR', 'Proof restore was canceled.'); // NEW
        await absent(); await fs.rename(staging, target); installed = true; return { directory: target, scope: pinned, storage: header.storage, roots: header.roots, objects: count }; // CHANGE
    } finally { // NEW
        await active?.handle?.close(); // NEW
        if (!installed) { if (path.dirname(staging) !== parent || !path.basename(staging).startsWith('.trellis-proof-restore-')) throw proofError('PROOF_SCOPE', 'Restore staging escaped its owner.'); await fs.rm(staging, { recursive: true, force: true }); } // NEW
    } // NEW
} // NEW
