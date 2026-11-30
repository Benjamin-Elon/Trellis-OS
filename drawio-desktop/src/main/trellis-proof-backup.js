/** Framed streaming proof backups. Hashes authenticate content; the caller verifies signed roots. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { canonical } from './trellis-share-protocol.js'; // NEW
import { LIMITS, parseJson } from './trellis-input-policy.js'; // NEW
import { createProofStore, proofScope, validateProofRef, proofBudget, proofError } from './trellis-proof-store.js'; // NEW

const namespaces = ['record', 'index', 'image', 'manifest']; // NEW
const format = 'trellis-proof-backup', maximumFrame = Math.ceil(LIMITS.raster * 4 / 3) + 8192; // NEW
const frame = value => Buffer.from(canonical(value) + '\n'); // NEW

/** Verify all explicit record dependencies and index edges without building a dependency graph in memory. */ // NEW
async function checkEdges(store, ref) { // NEW
    if (ref.kind === 'record') { // NEW
        const record = await store.readRecord(ref); // NEW
        for (const dependency of record.dependencies) { const actual = await store.describe(dependency.kind, dependency.hash); if (canonical(actual) !== canonical(dependency)) throw proofError('PROOF_HASH', 'A retained proof dependency has different metadata.'); } // NEW
    } else if (ref.kind === 'index') { // NEW
        const node = await store.read(ref), entries = node?.kind === 'bucket' ? node.entries : node?.kind === 'branch' ? node.children : null; // NEW
        if (node?.version !== 1 || !Array.isArray(entries) || entries.length > 32) throw proofError('INVALID_PROOF', 'Invalid retained directory index.'); // NEW
        for (const [, hash] of entries) await store.describe(node.kind === 'bucket' ? 'record' : 'index', hash); // NEW
    } // NEW
} // NEW

/** Enumerate each immutable address once. Retained historical/orphan files are preserved, not collected. */ // NEW
async function* addresses(store) { // NEW
    for (const kind of namespaces) { // NEW
        let entries; try { entries = await fs.opendir(path.join(store.directory, kind)); } catch (error) { if (error.code === 'ENOENT') continue; throw error; } // NEW
        for await (const entry of entries) { // NEW
            const match = /^([a-f0-9]{64})\.(json|bin)$/.exec(entry.name); // NEW
            if (!entry.isFile() || !match || match[2] !== (kind === 'image' ? 'bin' : 'json')) throw proofError('INVALID_PROOF', 'Unexpected content in retained proof storage.'); // NEW
            yield await store.describe(kind, match[1]); // NEW
        } // NEW
    } // NEW
} // NEW

/** Consume as an async iterable with stream backpressure. A missing footer never represents a complete backup. */ // NEW
export async function* exportProofBackup({ store, roots, verifyRoots, signal }) { // NEW
    if (typeof verifyRoots !== 'function' || !Array.isArray(roots) || !roots.length || roots.length > 100) throw proofError('INVALID_PROOF', 'A backup requires verified signed roots.'); // NEW
    for (const root of roots) validateProofRef(root, store.scope); // NEW
    await verifyRoots(roots, store); // NEW
    const checksum = crypto.createHash('sha256'); let count = 0; // NEW
    const header = frame({ format, version: 1, scope: store.scope, roots }); checksum.update(header); yield header; // NEW
    for await (const ref of addresses(store)) { // NEW
        const budget = proofBudget({ signal }); await checkEdges(store, ref); const bytes = await store.readBytes(ref, budget); // NEW
        const content = frame({ kind: 'object', ref, base64: bytes.toString('base64') }); checksum.update(content); count++; yield content; // NEW
    } // NEW
    // Recheck roots after enumeration so callers can fence a changing captured project revision. // NEW
    await verifyRoots(roots, store); yield frame({ kind: 'complete', count, hash: checksum.digest('hex') }); // NEW
} // NEW

/** Split arbitrary transport chunks with a hard upper bound before decoding or parsing a frame. */ // NEW
async function* frames(input, signal) { // NEW
    let pending = [], pendingBytes = 0; // NEW
    for await (const chunk of input) { // NEW
        if (signal?.aborted) throw proofError('ABORT_ERR', 'Proof restore was canceled.'); // NEW
        const bytes = Buffer.from(chunk); let offset = 0; // NEW
        while (offset < bytes.length) { // NEW
            const newline = bytes.indexOf(10, offset), end = newline < 0 ? bytes.length : newline; // NEW
            if (pendingBytes + end - offset > maximumFrame) throw proofError('INPUT_LIMIT', 'Backup frame exceeds its byte limit.'); // NEW
            pending.push(bytes.subarray(offset, end)); pendingBytes += end - offset; // NEW
            if (newline < 0) break; // NEW
            yield Buffer.concat(pending, pendingBytes); pending = []; pendingBytes = 0; offset = newline + 1; // NEW
        } // NEW
    } // NEW
    if (pendingBytes) throw proofError('PROOF_INCOMPLETE', 'Proof backup ended in an incomplete frame.'); // NEW
} // NEW

/** Only a previously absent destination can be installed; staging is owned and removed on any failure. */ // NEW
export async function restoreProofBackup({ input, destination, scope, verifyRoots, signal }) { // NEW
    const pinned = proofScope(scope), target = path.resolve(destination), parent = path.dirname(target); // NEW
    if (typeof verifyRoots !== 'function' || parent === target) throw proofError('INVALID_PROOF', 'Restore requires signed-root verification and a new destination.'); // NEW
    const absent = async () => { try { await fs.lstat(target); throw proofError('PROOF_DESTINATION_EXISTS', 'Restore destination already exists.'); } catch (error) { if (error.code !== 'ENOENT') throw error; } }; // NEW
    await absent(); await fs.mkdir(parent, { recursive: true }); const staging = await fs.mkdtemp(path.join(parent, '.trellis-proof-restore-')); // NEW
    const writeImmutable = async (filename, value) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, value, { flag: 'wx' }); }; // NEW
    const store = createProofStore({ directory: staging, scope: pinned, writeImmutable }), checksum = crypto.createHash('sha256'); // NEW
    let header = null, completed = false, count = 0, installed = false; // NEW
    try { // NEW
        for await (const raw of frames(input, signal)) { // NEW
            if (completed) throw proofError('INVALID_PROOF', 'Backup contains data after its completion marker.'); // NEW
            const value = parseJson(raw.toString('utf8'), maximumFrame); // NEW
            if (canonical(value) !== raw.toString('utf8')) throw proofError('INVALID_PROOF', 'Backup frames must be canonical.'); // NEW
            if (!header) { // NEW
                if (value.format !== format || value.version !== 1 || canonical(proofScope(value.scope)) !== canonical(pinned) || !Array.isArray(value.roots) || !value.roots.length || value.roots.length > 100 || Object.keys(value).some(key => !['format', 'version', 'scope', 'roots'].includes(key))) throw proofError('INVALID_PROOF', 'Unsupported proof backup header.'); // NEW
                for (const root of value.roots) validateProofRef(root, pinned); header = value; // NEW
            } else if (value.kind === 'complete') { // NEW
                if (value.count !== count || value.hash !== checksum.digest('hex') || Object.keys(value).some(key => !['kind', 'count', 'hash'].includes(key))) throw proofError('PROOF_INCOMPLETE', 'Proof backup completion check failed.'); // NEW
                completed = true; continue; // NEW
            } else { // NEW
                if (value.kind !== 'object' || typeof value.base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value.base64) || Object.keys(value).some(key => !['kind', 'ref', 'base64'].includes(key))) throw proofError('INVALID_PROOF', 'Invalid proof backup object.'); // NEW
                validateProofRef(value.ref, pinned); const bytes = Buffer.from(value.base64, 'base64'); // NEW
                if (bytes.length !== value.ref.bytes || bytes.toString('base64') !== value.base64) throw proofError('PROOF_HASH', 'Backup content size differs from its reference.'); // NEW
                const candidate = value.ref.kind === 'image' ? bytes : parseJson(bytes.toString('utf8'), value.ref.bytes), stored = await store.put(value.ref.kind, candidate); // NEW
                if (canonical(stored) !== canonical(value.ref)) throw proofError('PROOF_HASH', 'Backup content differs from its address.'); // NEW
                count++; // NEW
            } // NEW
            checksum.update(raw); checksum.update('\n'); // NEW
        } // NEW
        if (!completed) throw proofError('PROOF_INCOMPLETE', 'Proof backup is missing its completion marker.'); // NEW
        for await (const ref of addresses(store)) await checkEdges(store, ref); // NEW
        for (const root of header.roots) await store.readBytes(root, proofBudget({ signal })); // NEW
        await verifyRoots(header.roots, store); if (signal?.aborted) throw proofError('ABORT_ERR', 'Proof restore was canceled.'); // NEW
        await absent(); await fs.rename(staging, target); installed = true; return { directory: target, scope: pinned, roots: header.roots, objects: count }; // NEW
    } finally { // NEW
        if (!installed) { // NEW
            // Only the exact, newly allocated sibling staging directory is eligible for cleanup. // NEW
            if (path.dirname(staging) !== parent || !path.basename(staging).startsWith('.trellis-proof-restore-')) throw proofError('PROOF_SCOPE', 'Restore staging path escaped its owner.'); // NEW
            await fs.rm(staging, { recursive: true, force: true }); // NEW
        } // NEW
    } // NEW
} // NEW
