/** Signed roots authenticate independently verifiable pages without materializing a directory. */ // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { changeExchangeArchiveProof, readExchangeArchiveIndex, readExchangeArchivePage } from './trellis-exchange-archive.js'; // NEW
import { checkProofBudget, proofBudget, proofError, validateProofRef } from './trellis-proof-store.js'; // NEW

/** Root publication belongs to the calling coordinator's existing serialized acceptance path. */ // NEW
export function createProofDirectory(store) { // NEW
    const rootHash = root => { if (root === null) return null; validateProofRef(root, store.scope); if (root.kind !== 'index') throw proofError('INVALID_PROOF', 'Expected a directory index root.'); return root.hash; }; // NEW
    const load = budget => async hash => { checkProofBudget(budget); return store.read(await store.describe('index', hash), budget); }; // NEW
    async function lookup(root, key, budget = proofBudget()) { // NEW
        const found = await readExchangeArchiveIndex(rootHash(root), key, load(budget)); // NEW
        return { ref: found.value ? await store.describe('record', found.value) : null, nodes: found.proof }; // NEW
    } // NEW
    async function prepare(root, key, ref, budget = proofBudget()) { // NEW
        if (ref !== null) { validateProofRef(ref, store.scope); if (ref.kind !== 'record') throw proofError('INVALID_PROOF', 'Directory values must be proof records.'); await store.readRecord(ref, budget); } // NEW
        const before = rootHash(root), current = await readExchangeArchiveIndex(before, key, load(budget)), change = changeExchangeArchiveProof(before, key, ref?.hash || null, current.proof); // NEW
        for (const { address, node } of change.nodes) { const stored = await store.put('index', node, { budget }); if (stored.hash !== address) throw proofError('PROOF_HASH', 'Directory node encoding diverged.'); } // NEW
        return { beforeRoot: root, root: change.root ? await store.describe('index', change.root) : null, proof: current.proof }; // NEW
    } // NEW
    /** Apply the same ordered edits, publishing only nodes reachable from the final root. */ // NEW
    async function prepareBatch(root, changes, budget = proofBudget()) {
        if (changes.length > 128) throw proofError('INPUT_LIMIT', 'Too many proof directory edits.');
        const pending = new Map(), read = load(budget);
        let hash = rootHash(root);
        for (const [key, ref] of changes) {
            checkProofBudget(budget);
            validateProofRef(ref, store.scope);
            if (ref.kind !== 'record') throw proofError('INVALID_PROOF', 'Directory values must be proof records.');
            await store.readRecord(ref, budget);
            const current = await readExchangeArchiveIndex(hash, key, address => pending.get(address) || read(address));
            const change = changeExchangeArchiveProof(hash, key, ref.hash, current.proof);
            for (const { address, node } of change.nodes) pending.set(address, node);
            hash = change.root;
        }
        async function persist(address) {
            const node = pending.get(address);
            if (!node) return;
            if (node.kind === 'branch') for (const [, child] of node.children) await persist(child);
            const stored = await store.put('index', node, { budget });
            if (stored.hash !== address) throw proofError('PROOF_HASH', 'Directory node encoding diverged.');
            pending.delete(address);
        }
        await persist(hash);
        return hash ? store.describe('index', hash) : null;
    }
    async function page(root, { cursor = null, limit = 30 } = {}, budget = proofBudget()) { // NEW
        const selected = rootHash(root); // NEW
        if (cursor && (cursor.root !== selected || typeof cursor.after !== 'string' || Object.keys(cursor).some(key => !['root', 'after'].includes(key)))) throw proofError('PROOF_ROOT_CHANGED', 'The directory changed. Restart pagination.'); // NEW
        const result = await readExchangeArchivePage(selected, { after: cursor?.after || null, limit }, load(budget)); // NEW
        const entries = []; for (const [key, hash] of result.entries) entries.push({ key, ref: await store.describe('record', hash) }); // NEW
        return { root, cursor, limit, entries, next: result.next ? { root: selected, after: result.next } : null, nodes: result.nodes }; // NEW
    } // NEW
    return Object.freeze({ lookup, prepare, prepareBatch, page }); // CHANGE
} // NEW

/** A page cannot hide, reorder, duplicate, or invent entries under its pinned signed root. */ // NEW
export async function verifyProofDirectoryPage(page, root, scope) { // NEW
    if (root !== null) { validateProofRef(root, scope); if (root.kind !== 'index') throw proofError('INVALID_PROOF', 'Expected a directory index root.'); } // NEW
    if (!page || canonical(page.root) !== canonical(root) || !Array.isArray(page.nodes) || page.nodes.length > 6501 || !Array.isArray(page.entries) || page.entries.length > 100) throw proofError('INVALID_PROOF', 'Invalid directory page.'); // NEW
    if (page.cursor && (page.cursor.root !== (root?.hash || null) || Object.keys(page.cursor).some(key => !['root', 'after'].includes(key)))) throw proofError('PROOF_ROOT_CHANGED', 'The directory changed. Restart pagination.'); // NEW
    const nodes = new Map(); let bytes = 0; // NEW
    for (const node of page.nodes) { const raw = canonical(node), size = Buffer.byteLength(raw); if (size > 16384 || (bytes += size) > 8 * 1024 * 1024) throw proofError('INPUT_LIMIT', 'Authenticated page exceeds its byte limit.'); nodes.set(digest(raw), node); } // NEW
    const result = await readExchangeArchivePage(root?.hash || null, { after: page.cursor?.after || null, limit: page.limit }, async address => { if (!nodes.has(address)) throw proofError('INVALID_PROOF', 'Incomplete authenticated directory page.'); return nodes.get(address); }); // NEW
    for (const entry of page.entries) { validateProofRef(entry.ref, scope); if (entry.ref.kind !== 'record') throw proofError('INVALID_PROOF', 'Invalid directory value.'); } // NEW
    const next = result.next ? { root: root.hash, after: result.next } : null; // NEW
    if (canonical(result.entries) !== canonical(page.entries.map(entry => [entry.key, entry.ref.hash])) || canonical(next) !== canonical(page.next)) throw proofError('INVALID_PROOF', 'Directory page differs from its signed root.'); // NEW
    return page.entries; // NEW
} // NEW
